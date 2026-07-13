"""Small, fail-closed process boundary around KiCad's official kicad-python API."""

from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path
from typing import Any


def _version_text(value: Any) -> str:
    return str(value)


def _board_path(board: Any) -> Path:
    project_path = Path(str(board.get_project().path)).resolve()
    return project_path.parent / str(board.name)


def _envelope(kicad: Any, status: str, data: Any = None, error: Any = None) -> dict[str, Any]:
    response: dict[str, Any] = {
        "status": status,
        "apiVersion": "1.0",
        "kicadVersion": _version_text(kicad.get_version()),
    }
    if data is not None:
        response["data"] = data
    if error is not None:
        response["error"] = error
    return response


def _set_property(board: Any, target: str, value: str) -> tuple[Any, str, str]:
    try:
        reference, property_name = target.rsplit(".", 1)
    except ValueError as exc:
        raise ValueError("set-property target must use REFERENCE.Property syntax") from exc
    footprints = list(board.get_footprints())
    footprint = next(
        (item for item in footprints if item.reference_field.text.value == reference), None
    )
    if footprint is None:
        raise ValueError(f"board footprint does not exist: {reference}")
    if property_name == "Reference":
        footprint.reference_field.text.value = value
    elif property_name == "Value":
        footprint.value_field.text.value = value
    else:
        raise ValueError("KiCad 9 guarded IPC supports only Reference and Value board properties")
    board.update_items(footprint)
    return footprint, property_name, value


def _transaction(kicad: Any, request: dict[str, Any]) -> dict[str, Any]:
    target = Path(str(request.get("targetPath", ""))).resolve()
    if target.suffix != ".kicad_pcb":
        raise NotImplementedError(
            "KiCad 9/10 IPC mutations support PCB documents only; use the deterministic schematic writer for schematics"
        )
    board = kicad.get_board()
    open_path = _board_path(board)
    board = kicad.get_board()
    if open_path != target:
        raise ValueError(f"open board does not match requested target: {target.name}")
    before = board.get_as_string()
    snapshot_ref = "snapshot:sha256:" + hashlib.sha256(before.encode("utf-8")).hexdigest()
    commit = board.begin_commit()
    try:
        edits = request.get("edits")
        if not isinstance(edits, list) or not edits:
            raise ValueError("transaction requires at least one edit")
        applied = []
        for edit in edits:
            if not isinstance(edit, dict) or edit.get("op") != "set-property":
                raise NotImplementedError(
                    "this KiCad IPC version supports only set-property guarded board edits"
                )
            applied.append(
                _set_property(board, str(edit.get("target", "")), str(edit.get("value", "")))
            )
        for footprint, property_name, expected in applied:
            actual = (
                footprint.reference_field.text.value
                if property_name == "Reference"
                else footprint.value_field.text.value
            )
            if actual != expected:
                raise ValueError(f"post-mutation validation failed for {property_name}")
        after = board.get_as_string()
        if not after or after == before:
            raise ValueError("transaction produced no validated board change")
        board.push_commit(commit, f"PCB Design AI {request.get('idempotencyKey', 'transaction')}")
        return {
            "snapshotRef": snapshot_ref,
            "validationPassed": True,
            "rolledBack": False,
            "findings": [],
        }
    except Exception:
        board.drop_commit(commit)
        raise


def _execute(kicad: Any, request: dict[str, Any]) -> dict[str, Any]:
    operation = request.get("operation")
    if operation == "get-version":
        kicad.ping()
        return _envelope(kicad, "ok", {"compatible": bool(kicad.check_version())})
    if operation == "get-open-documents":
        board = kicad.get_board()
        path = _board_path(board)
        return _envelope(
            kicad,
            "ok",
            {"documents": [{"type": "board", "path": str(path)}]},
        )
    if operation == "transaction":
        return _envelope(kicad, "ok", _transaction(kicad, request))
    return _envelope(
        kicad,
        "error",
        error={"code": "INVALID_REQUEST", "message": f"unsupported bridge operation: {operation}"},
    )


def main() -> None:
    try:
        request = json.load(sys.stdin)
        if not isinstance(request, dict):
            raise ValueError("request must be a JSON object")
        from kipy import KiCad

        kicad = KiCad(
            socket_path=os.environ.get("KICAD_API_SOCKET"),
            kicad_token=os.environ.get("KICAD_API_TOKEN"),
            client_name="dev.whitechart.pcb-design-ai",
        )
        try:
            response = _execute(kicad, request)
        finally:
            kicad.close()
    except NotImplementedError as exc:
        response = {
            "status": "error", "apiVersion": "unknown", "kicadVersion": "unknown",
            "error": {"code": "CAPABILITY_UNAVAILABLE", "message": str(exc)},
        }
    except ValueError as exc:
        response = {
            "status": "error", "apiVersion": "unknown", "kicadVersion": "unknown",
            "error": {"code": "INVALID_REQUEST", "message": str(exc)},
        }
    except Exception as exc:  # KiCad transport errors are intentionally normalized.
        busy = "busy" in type(exc).__name__.lower() or "busy" in str(exc).lower()
        response = {
            "status": "busy" if busy else "error",
            "apiVersion": "unknown", "kicadVersion": "unknown",
            **({} if busy else {"error": {
                "code": "EXTERNAL_TOOL_FAILED",
                "message": "KiCad IPC communication failed.",
                "remediation": "Confirm the API server is enabled and the authenticated PCB editor is responsive.",
            }}),
        }
    json.dump(response, sys.stdout, separators=(",", ":"))
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
