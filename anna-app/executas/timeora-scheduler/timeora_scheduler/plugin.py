"""Entry point for the Timeora Scheduler Executa."""

from __future__ import annotations

import json
import signal
import sys

from .rpc import Host
from .tools import MANIFEST, TOOLS


def main() -> None:
    if "--print-manifest" in sys.argv[1:]:
        text = json.dumps(MANIFEST, ensure_ascii=False, indent=2) + "\n"
        sys.stdout.buffer.write(text.encode("utf-8"))
        return

    protocol_in = sys.stdin.buffer
    protocol_out = sys.stdout.buffer
    # Anything that prints by accident must never corrupt the protocol stream.
    sys.stdout = sys.stderr

    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))

    Host(manifest=MANIFEST, tools=TOOLS, stdin=protocol_in, stdout=protocol_out).run()


if __name__ == "__main__":
    main()
