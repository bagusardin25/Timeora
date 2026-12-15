"""The vendored scheduling core must stay identical to the backend's."""

from __future__ import annotations

import pytest

from conftest import EXECUTA_DIR

_parents = EXECUTA_DIR.parents
# In a container only the executa dir is mounted, so the repo root may not exist.
BACKEND_CORE = _parents[2] / "backend" / "app" / "core" if len(_parents) > 2 else EXECUTA_DIR / "_absent"
VENDORED_CORE = EXECUTA_DIR / "timeora_scheduler" / "core"


@pytest.mark.parametrize("name", ["nlparser.py", "conflicts.py", "prompts.py"])
def test_vendored_file_matches_backend(name):
    source = BACKEND_CORE / name
    if not source.exists():
        pytest.skip("backend checkout not present")
    assert (VENDORED_CORE / name).read_bytes() == source.read_bytes(), (
        f"{name} drifted from backend/app/core; run scripts/sync_core.py"
    )
