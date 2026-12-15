#!/usr/bin/env bash
# Build the linux-x86_64 release archive for Anna Cloud Agent.
#
# Run inside a Linux x86_64 container from the executa directory, e.g.:
#   docker run --rm --platform linux/amd64 -v "$PWD":/src -w /src python:3.12-slim \
#     bash scripts/build_linux.sh
#
# Output: dist/timeora-scheduler-v<version>-linux-x86_64.tar.gz containing bin/timeora-scheduler
set -euo pipefail

VERSION=$(python -c "import tomllib; print(tomllib.load(open('pyproject.toml','rb'))['project']['version'])")
NAME=timeora-scheduler
WORK=$(mktemp -d)

pip install --quiet --disable-pip-version-check "pyinstaller==6.*"
pyinstaller --onefile --clean --noconfirm \
  --name "$NAME" \
  --distpath "$WORK/out" --workpath "$WORK/build" --specpath "$WORK" \
  run_plugin.py

mkdir -p "$WORK/stage/bin" dist
cp "$WORK/out/$NAME" "$WORK/stage/bin/$NAME"
chmod +x "$WORK/stage/bin/$NAME"
ARCHIVE="dist/$NAME-v$VERSION-linux-x86_64.tar.gz"
tar -C "$WORK/stage" -czf "$ARCHIVE" bin
echo "built $ARCHIVE"

# Smoke test: describe must answer with one JSON line and the process must exit on EOF.
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"describe"}' | "$WORK/stage/bin/$NAME" > "$WORK/describe.out"
python - "$WORK/describe.out" <<'PY'
import json, sys
lines = [l for l in open(sys.argv[1], encoding="utf-8").read().splitlines() if l.strip()]
assert len(lines) == 1, lines
frame = json.loads(lines[0])
assert frame["id"] == 1 and isinstance(frame["result"], dict), frame
print("smoke ok:", [t["name"] for t in frame["result"]["tools"]])
PY
