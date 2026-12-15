"""Copy Timeora's pure-Python scheduling core into the Executa package.

Usage (from anywhere):  python anna-app/executas/timeora-scheduler/scripts/sync_core.py
"""

from __future__ import annotations

import shutil
from pathlib import Path

EXECUTA_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = EXECUTA_DIR.parents[2]
SOURCE = REPO_ROOT / "backend" / "app" / "core"
TARGET = EXECUTA_DIR / "timeora_scheduler" / "core"
VENDORED = ("nlparser.py", "conflicts.py", "prompts.py")


def main() -> None:
    for name in VENDORED:
        shutil.copyfile(SOURCE / name, TARGET / name)
        print(f"synced {name}")


if __name__ == "__main__":
    main()
