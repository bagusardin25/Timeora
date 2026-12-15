"""Minimal Executa runtime: line-delimited JSON-RPC 2.0 over stdio.

Standard library only, so the plugin packages into a single PyInstaller
binary with no third-party dependencies.

The reader thread (``Host.run``) owns stdin. Each line is either:

* a request from the Agent (has ``method``): handed to a worker pool so a
  slow ``invoke`` never blocks ``describe`` / ``health``;
* a response to one of our reverse RPCs (``sampling/createMessage``,
  ``storage/*``): matched by ``id`` to the worker waiting in ``Host.call``.

stdout carries protocol frames only. ``Host`` writes through a lock, one
single-line JSON object per frame, flushed every time.
"""

from __future__ import annotations

import json
import sys
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import IO, Any, Callable

PROTOCOL_VERSION = "2.0"

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603


def log(message: str) -> None:
    """Logs go to stderr; the Agent shows them in the trace view."""
    print(message, file=sys.stderr, flush=True)


class ToolError(Exception):
    """Expected, user-facing failure -> ``{"success": false, "error": ...}``."""


class InvalidParams(Exception):
    """Caller passed bad arguments -> JSON-RPC ``-32602``."""


class ReverseRpcError(Exception):
    """The host answered a reverse RPC with an error frame (or never answered)."""

    def __init__(self, method: str, code: int | None, message: str, data: Any = None):
        super().__init__(f"{method} failed ({code}): {message}")
        self.method = method
        self.code = code
        self.message = message
        self.data = data


@dataclass
class _Pending:
    event: threading.Event = field(default_factory=threading.Event)
    frame: dict[str, Any] | None = None


@dataclass
class InvokeContext:
    """What a tool handler gets besides its arguments."""

    host: "Host"
    invoke_id: str | None
    credentials: dict[str, Any]

    def call(self, method: str, params: dict[str, Any], timeout: float = 30.0) -> Any:
        return self.host.call(method, params, invoke_id=self.invoke_id, timeout=timeout)


ToolHandler = Callable[[dict[str, Any], InvokeContext], dict[str, Any]]


class Host:
    def __init__(
        self,
        *,
        manifest: dict[str, Any],
        tools: dict[str, ToolHandler],
        stdin: IO[bytes],
        stdout: IO[bytes],
        workers: int = 4,
    ) -> None:
        self.manifest = manifest
        self.tools = tools
        self._stdin = stdin
        self._stdout = stdout
        self._write_lock = threading.Lock()
        self._pending: dict[str, _Pending] = {}
        self._pending_lock = threading.Lock()
        self._pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="invoke")
        self._closed = False
        self.negotiated_version = "1.1"

    # ------------------------------------------------------------------ I/O

    def _write(self, frame: dict[str, Any]) -> None:
        line = json.dumps(frame, ensure_ascii=False, separators=(",", ":")) + "\n"
        with self._write_lock:
            self._stdout.write(line.encode("utf-8"))
            self._stdout.flush()

    def _reply(self, req_id: Any, result: Any) -> None:
        self._write({"jsonrpc": "2.0", "id": req_id, "result": result})

    def _error(self, req_id: Any, code: int, message: str) -> None:
        self._write({"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}})

    # -------------------------------------------------------------- run loop

    def run(self) -> None:
        log(f"[timeora-scheduler] started, manifest v{self.manifest.get('version')}")
        try:
            while True:
                raw = self._stdin.readline()
                if not raw:  # EOF: the Agent wants us gone.
                    break
                line = raw.decode("utf-8", errors="replace").strip()
                if line:
                    self._route(line)
        finally:
            self._shutdown()

    def _route(self, line: str) -> None:
        try:
            frame = json.loads(line)
        except json.JSONDecodeError as exc:
            self._error(None, PARSE_ERROR, f"Parse error: {exc}")
            return
        if not isinstance(frame, dict):
            self._error(None, INVALID_REQUEST, "Frame must be a JSON object")
            return
        if "method" in frame:
            self._pool.submit(self._dispatch, frame)
            return
        # A response to one of our reverse RPCs.
        key = str(frame.get("id"))
        with self._pending_lock:
            pending = self._pending.get(key)
        if pending is None:
            log(f"[timeora-scheduler] dropping response for unknown id {key!r}")
            return
        pending.frame = frame
        pending.event.set()

    def _shutdown(self) -> None:
        self._closed = True
        # Wake any worker still waiting on the host so it can finish cleanly.
        with self._pending_lock:
            for pending in self._pending.values():
                pending.event.set()
        self._pool.shutdown(wait=True, cancel_futures=True)
        log("[timeora-scheduler] stdin closed, exiting")

    # ------------------------------------------------------------- dispatch

    def _dispatch(self, frame: dict[str, Any]) -> None:
        method = frame.get("method")
        req_id = frame.get("id")
        params = frame.get("params") or {}
        is_notification = "id" not in frame
        try:
            if method == "initialize":
                result = self._initialize(params)
            elif method == "describe":
                result = self.manifest
            elif method == "health":
                result = {"status": "ready", "message": "", "details": {}}
            elif method == "invoke":
                result = self._invoke(params)
            else:
                if not is_notification:
                    self._error(req_id, METHOD_NOT_FOUND, f"Method not found: {method}")
                return
        except InvalidParams as exc:
            if not is_notification:
                self._error(req_id, INVALID_PARAMS, str(exc))
            return
        except _MethodNotFound as exc:
            if not is_notification:
                self._error(req_id, METHOD_NOT_FOUND, str(exc))
            return
        except Exception:  # noqa: BLE001 - last line of defence
            # Full detail goes to the Agent trace (stderr); callers get no internals.
            log(traceback.format_exc())
            if not is_notification:
                self._error(req_id, INTERNAL_ERROR, "Internal error")
            return
        if not is_notification:
            self._reply(req_id, result)

    def _initialize(self, params: dict[str, Any]) -> dict[str, Any]:
        offered = str(params.get("protocolVersion") or "1.1")
        self.negotiated_version = PROTOCOL_VERSION if offered.startswith("2") else offered
        return {
            "protocolVersion": self.negotiated_version,
            "server_info": {
                "name": self.manifest.get("name", "timeora-scheduler"),
                "version": self.manifest.get("version", "0.0.0"),
            },
            # We call sampling/createMessage; storage/* needs no extra option.
            "capabilities": {"sampling": {}},
        }

    def _invoke(self, params: dict[str, Any]) -> dict[str, Any]:
        tool = params.get("tool")
        if not isinstance(tool, str) or not tool:
            raise InvalidParams("invoke requires params.tool")
        handler = self.tools.get(tool)
        if handler is None:
            raise _MethodNotFound(f"Unknown tool: {tool}")
        arguments = params.get("arguments") or {}
        if not isinstance(arguments, dict):
            raise InvalidParams("params.arguments must be an object")
        context = params.get("context") or {}
        ctx = InvokeContext(
            host=self,
            invoke_id=context.get("invoke_id") or params.get("invoke_id"),
            credentials=context.get("credentials") or {},
        )
        started = time.monotonic()
        try:
            data = handler(arguments, ctx)
        except ToolError as exc:
            return {"success": False, "error": str(exc)}
        duration_ms = int((time.monotonic() - started) * 1000)
        return {"success": True, "data": data, "duration_ms": duration_ms}

    # ---------------------------------------------------------- reverse RPC

    def call(
        self,
        method: str,
        params: dict[str, Any],
        *,
        invoke_id: str | None = None,
        timeout: float = 30.0,
    ) -> Any:
        """Send a reverse RPC to the host and block until it answers."""
        if self._closed:
            raise ReverseRpcError(method, None, "host channel closed")
        req_id = f"rr-{uuid.uuid4().hex}"
        payload = dict(params)
        if invoke_id:
            ctx = dict(payload.get("context") or {})
            ctx.setdefault("invoke_id", invoke_id)
            payload["context"] = ctx
        pending = _Pending()
        with self._pending_lock:
            self._pending[req_id] = pending
        try:
            self._write({"jsonrpc": "2.0", "id": req_id, "method": method, "params": payload})
            if not pending.event.wait(timeout):
                raise ReverseRpcError(method, None, f"no answer within {timeout:.0f}s")
        finally:
            with self._pending_lock:
                self._pending.pop(req_id, None)
        frame = pending.frame
        if frame is None:
            raise ReverseRpcError(method, None, "host channel closed")
        if "error" in frame:
            err = frame.get("error") or {}
            raise ReverseRpcError(method, err.get("code"), str(err.get("message")), err.get("data"))
        return frame.get("result")


class _MethodNotFound(Exception):
    pass
