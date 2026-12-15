# Timeora on Anna (spike)

An [Anna](https://anna.partners/) App that brings Timeora's bilingual
scheduling core to the Anna platform, for the Anna Founding Builder Program.

```
anna-app/
├── app.json                 # App metadata + bundled Executa directory
├── manifest.json            # Schema 4: App UI + required (bundled) Executa
├── bundle/                  # Static SPA (no build step)
└── executas/timeora-scheduler/
    ├── executa.json         # Dev command + binary distribution
    ├── manifest.json        # Generated: what `describe` returns
    ├── run_plugin.py        # PyInstaller entry
    ├── timeora_scheduler/   # Standard-library-only Python Executa
    │   ├── rpc.py           # JSON-RPC 2.0 over stdio, reverse RPC
    │   ├── tools.py         # plan_event / save_event / list_events / delete_event
    │   ├── store.py         # storage/* (scope "tool"), one key per day
    │   ├── normalize.py     # Ported from backend/app/core/ai_parse.py
    │   └── core/            # Copies of backend/app/core: nlparser, conflicts, prompts
    ├── scripts/             # sync_core.py, build_linux.sh
    └── tests/               # Fake Anna host over real stdio pipes
```

## How a request flows

1. The page calls `plan_event` with the text, the user's local date and time zone.
2. The Executa asks the host LLM through `sampling/createMessage` (JSON mode,
   Timeora's existing parse prompt). No API key ships with the app; Anna bills
   the user's credits, which is what makes the run count as a Qualified App Run.
3. If sampling fails, Timeora's offline bilingual parser takes over and the
   result is marked `source: "offline"` (such runs do not count towards MAU).
4. The day's saved events are read with `storage/get`, then conflicts and up to
   three alternatives come from Timeora's `conflicts.py`.
5. `save_event` re-checks conflicts and writes with `storage/set`.

## Develop

```bash
cd anna-app/executas/timeora-scheduler
uv run --no-project --with "pytest>=8" python -m pytest -q   # protocol + tool tests
python -m timeora_scheduler --print-manifest > manifest.json  # after changing tools.py
python scripts/sync_core.py                                   # after changing backend/app/core
```

## Build the Cloud Agent binary (linux-x86_64)

```bash
cd anna-app/executas/timeora-scheduler
docker run --rm --platform linux/amd64 -v "$PWD":/src -w /src python:3.12-slim \
  bash -c 'apt-get update -qq && apt-get install -y -qq binutils && bash scripts/build_linux.sh'
```

Produces `dist/timeora-scheduler-v<version>-linux-x86_64.tar.gz` with
`bin/timeora-scheduler`. Run the tests against it with
`TIMEORA_EXECUTA_CMD=/path/to/bin/timeora-scheduler`.

## Check with the official CLI

Verified with `@anna-ai/cli` 0.1.74 (`npm i -D @anna-ai/cli` in a project of its
own, then call `npx anna-app …`), no account needed:

```bash
cd anna-app
anna-app validate --strict
anna-app executa dev --dir executas/timeora-scheduler --describe --json --no-sampling --storage off
anna-app executa dev --dir executas/timeora-scheduler --invoke plan_event \
  --args '{"text":"meeting tim marketing besok jam 2 siang 45 menit","today":"2026-12-15"}' \
  --json --mock-sampling sampling-fixture.jsonl --storage memory
```

A sampling fixture is one JSON object per line, e.g.
`{"ns":"sampling","method":"createMessage","result":{"role":"assistant","content":{"type":"text","text":"{...event JSON...}"},"model":"mock-model","stopReason":"endTurn"}}`.

`npm install` in this folder installs the CLI locally; `npm run validate`,
`npm run tool:describe` and `npm run tool:plan` wrap the commands above.

## Publish flow (needs the developer account)

1. `npx anna-app login` — device flow; approve in the browser. Saves a PAT to
   `~/.config/anna/credentials.json`.
2. Build `dist/…linux-x86_64.tar.gz` (see above).
3. `npx anna-app apps push --dry-run`, then `npx anna-app apps push` — uploads the
   working draft and registers the bundled Executa (mints its `tool_id`).
   Identities are recorded in `.anna/` and `executas/timeora-scheduler/.anna/`.
4. Install the draft from the Developer Console and test it end to end on a
   Cloud Agent.
5. `npx anna-app apps cut 0.1.0` to freeze a version, then
   `npx anna-app apps submit-review`.

Current state (2026-12-15): app `timeora` (app_id 1227) is a draft at working
revision 1; bundled Executa `tool-timeora-timeora-scheduler-bhq2fwv7` v0.1.0
(`app_bundled`, unpublished). Steps 1–3 are done.
- Install the Executa as `private` on a Cloud Agent (/agents → Install Essentials)
  before switching it to `app_bundled` and submitting the App for review.
