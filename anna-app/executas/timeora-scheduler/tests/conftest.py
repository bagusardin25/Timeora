"""A fake Anna Agent that drives the Executa over real stdio pipes.

Set ``TIMEORA_EXECUTA_CMD`` to run the same tests against a built binary,
e.g. ``TIMEORA_EXECUTA_CMD=/tmp/stage/bin/timeora-scheduler``.
"""

from __future__ import annotations

import itertools
import json
import os
import queue
import shlex
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any, Callable

import pytest

EXECUTA_DIR = Path(__file__).resolve().parents[1]


class HostError(Exception):
    """Raise from a fake host handler to answer a reverse RPC with an error frame."""

    def __init__(self, code: int, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


HostHandler = Callable[[dict[str, Any]], Any]


class PluginProcess:
    def __init__(self) -> None:
        cmd_env = os.environ.get("TIMEORA_EXECUTA_CMD")
        cmd = shlex.split(cmd_env) if cmd_env else [sys.executable, "-m", "timeora_scheduler"]
        self.proc = subprocess.Popen(
            cmd,
            cwd=EXECUTA_DIR,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        self.raw_lines: list[bytes] = []
        self.reverse_calls: list[dict[str, Any]] = []
        self._frames: queue.Queue[dict[str, Any] | None] = queue.Queue()
        self._ids = itertools.count(1)
        self._stderr: list[bytes] = []
        threading.Thread(target=self._read_stdout, daemon=True).start()
        threading.Thread(target=self._read_stderr, daemon=True).start()

    def _read_stdout(self) -> None:
        assert self.proc.stdout is not None
        for raw in self.proc.stdout:
            self.raw_lines.append(raw)
            self._frames.put(json.loads(raw))
        self._frames.put(None)

    def _read_stderr(self) -> None:
        assert self.proc.stderr is not None
        for raw in self.proc.stderr:
            self._stderr.append(raw)

    @property
    def stderr(self) -> str:
        return b"".join(self._stderr).decode("utf-8", errors="replace")

    def send(self, frame: dict[str, Any] | str) -> None:
        assert self.proc.stdin is not None
        line = frame if isinstance(frame, str) else json.dumps(frame, ensure_ascii=False)
        self.proc.stdin.write(line.encode("utf-8") + b"\n")
        self.proc.stdin.flush()

    def next_frame(self, timeout: float = 15.0) -> dict[str, Any]:
        frame = self._frames.get(timeout=timeout)
        if frame is None:
            raise AssertionError(f"plugin exited; stderr:\n{self.stderr}")
        return frame

    def request(
        self,
        method: str,
        params: dict[str, Any] | None = None,
        host: dict[str, HostHandler] | None = None,
    ) -> dict[str, Any]:
        """Send a request, serve reverse RPCs with ``host``, return the final frame."""
        req_id = next(self._ids)
        frame: dict[str, Any] = {"jsonrpc": "2.0", "id": req_id, "method": method}
        if params is not None:
            frame["params"] = params
        self.send(frame)
        host = host or {}
        while True:
            incoming = self.next_frame()
            if "method" in incoming:
                self._serve_reverse(incoming, host)
                continue
            assert incoming.get("id") == req_id, f"unexpected frame {incoming}"
            return incoming

    def _serve_reverse(self, frame: dict[str, Any], host: dict[str, HostHandler]) -> None:
        self.reverse_calls.append(frame)
        handler = host.get(frame["method"])
        reply: dict[str, Any] = {"jsonrpc": "2.0", "id": frame["id"]}
        if handler is None:
            reply["error"] = {"code": -32601, "message": f"fake host has no {frame['method']}"}
        else:
            try:
                reply["result"] = handler(frame.get("params") or {})
            except HostError as exc:
                reply["error"] = {"code": exc.code, "message": exc.message}
        self.send(reply)

    def invoke(
        self,
        tool: str,
        arguments: dict[str, Any] | None = None,
        host: dict[str, HostHandler] | None = None,
        invoke_id: str = "inv-test-1",
    ) -> dict[str, Any]:
        return self.request(
            "invoke",
            {
                "tool": tool,
                "arguments": arguments or {},
                "context": {"invoke_id": invoke_id, "sampling_token": "t", "storage_token": "t"},
            },
            host,
        )

    def close(self, timeout: float = 10.0) -> int:
        assert self.proc.stdin is not None
        self.proc.stdin.close()
        return self.proc.wait(timeout=timeout)


class FakeStorage:
    """In-memory stand-in for Anna's storage/* reverse RPCs."""

    def __init__(self, initial: dict[str, Any] | None = None) -> None:
        self.data: dict[tuple[str, str], Any] = {
            ("tool", key): value for key, value in (initial or {}).items()
        }
        self.etags: dict[tuple[str, str], str] = {key: "e0" for key in self.data}
        self.sets: list[dict[str, Any]] = []

    def get(self, params: dict[str, Any]) -> dict[str, Any]:
        key = (params["scope"], params["key"])
        if key not in self.data:
            return {"value": None, "exists": False, "etag": None}
        return {"value": self.data[key], "exists": True, "etag": self.etags[key]}

    def write(self, key: tuple[str, str], value: Any) -> None:
        """Simulate another writer (e.g. a second window) changing the key."""
        self.data[key] = value
        self.etags[key] = f"e-other-{len(self.etags)}-{len(self.sets)}"

    def set(self, params: dict[str, Any]) -> dict[str, Any]:
        key = (params["scope"], params["key"])
        if "if_match" in params and params["if_match"] != self.etags.get(key):
            raise HostError(-32030, "PRECONDITION_FAILED: etag mismatch")
        self.sets.append(params)
        self.data[key] = params["value"]
        self.etags[key] = f"e{len(self.sets)}"
        return {"etag": self.etags[key], "size_bytes": len(json.dumps(params["value"]))}

    def handlers(self) -> dict[str, HostHandler]:
        return {"storage/get": self.get, "storage/set": self.set}


@pytest.fixture
def plugin():
    proc = PluginProcess()
    yield proc
    if proc.proc.poll() is None:
        proc.proc.kill()
        proc.proc.wait(timeout=5)
