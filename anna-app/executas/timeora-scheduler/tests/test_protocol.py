"""Wire-level checks against the Executa protocol (docs: executa-protocol, executa-lifecycle)."""

from __future__ import annotations

import json

from conftest import EXECUTA_DIR

ALLOWED_TYPES = {"string", "integer", "number", "boolean", "array", "object"}


def test_initialize_negotiates_v2(plugin):
    frame = plugin.request(
        "initialize",
        {"protocolVersion": "2.0", "capabilities": {"sampling": {"modalities": ["text"]}}},
    )
    result = frame["result"]
    assert result["protocolVersion"] == "2.0"
    assert "sampling" in result["capabilities"]
    assert result["server_info"]["name"] == "timeora-scheduler"


def test_describe_result_is_the_manifest_object(plugin):
    result = plugin.request("describe")["result"]
    assert isinstance(result, dict), "result must be the manifest object, not a string"
    assert "manifest" not in result and "success" not in result
    on_disk = json.loads((EXECUTA_DIR / "manifest.json").read_text(encoding="utf-8"))
    assert result == on_disk, "manifest.json is stale: run python -m timeora_scheduler --print-manifest"

    names = [tool["name"] for tool in result["tools"]]
    assert names == ["plan_event", "save_event", "list_events", "delete_event"]
    assert len(set(names)) == len(names)
    for tool in result["tools"]:
        assert tool["description"]
        assert isinstance(tool["parameters"], list)
        for param in tool["parameters"]:
            assert param["type"] in ALLOWED_TYPES, param
            assert param["description"]


def test_describe_matches_executa_json_version(plugin):
    executa = json.loads((EXECUTA_DIR / "executa.json").read_text(encoding="utf-8"))
    assert plugin.request("describe")["result"]["version"] == executa["version"]


def test_keeps_running_after_describe_and_exits_zero_on_eof(plugin):
    plugin.request("describe")
    assert plugin.request("health")["result"]["status"] == "ready"
    assert plugin.proc.poll() is None
    assert plugin.close() == 0


def test_stdout_carries_only_single_line_json(plugin):
    plugin.request("initialize", {"protocolVersion": "2.0"})
    plugin.request("describe")
    plugin.invoke("plan_event", {"text": "rapat besok jam 10", "today": "2026-12-15"})
    plugin.close()
    assert plugin.raw_lines
    for raw in plugin.raw_lines:
        assert raw.endswith(b"\n")
        assert raw.count(b"\n") == 1
        json.loads(raw)


def test_unknown_tool_is_method_not_found(plugin):
    frame = plugin.invoke("no_such_tool")
    assert frame["error"]["code"] == -32601


def test_unknown_method_is_method_not_found(plugin):
    frame = plugin.request("tools/list")
    assert frame["error"]["code"] == -32601


def test_bad_arguments_are_invalid_params(plugin):
    frame = plugin.invoke("save_event", {"date": "2026-12-16", "start_time": "10:00"})
    assert frame["error"]["code"] == -32602
    assert "title" in frame["error"]["message"]


def test_malformed_line_gets_parse_error_and_loop_continues(plugin):
    plugin.send("{not json")
    frame = plugin.next_frame()
    assert frame["id"] is None and frame["error"]["code"] == -32700
    assert plugin.request("health")["result"]["status"] == "ready"


def test_notifications_get_no_reply(plugin):
    plugin.send({"jsonrpc": "2.0", "method": "notifications/initialized"})
    # The next frame must answer health, proving nothing was written for the notification.
    assert plugin.request("health")["result"]["status"] == "ready"
