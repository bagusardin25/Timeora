import { AnnaAppRuntime } from "/static/anna-apps/_sdk/latest/index.js";

const TOOL_REF = "timeora-scheduler";
const $ = (id) => document.getElementById(id);

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta";
let anna = null;
let toolId = null;
let draft = null;

function pad(n) {
  return String(n).padStart(2, "0");
}

function isoDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(d, days) {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function formatDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

function endTime(start, minutes) {
  const [h, m] = start.split(":").map(Number);
  const total = h * 60 + m + minutes;
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
}

function setStatus(text, isError = false) {
  const el = $("status");
  el.textContent = text;
  el.classList.toggle("error", isError);
}

function describeError(error) {
  return `${error.message || error}${error.code ? ` (${error.code})` : ""}`;
}

async function call(method, args) {
  return anna.tools.invoke({ tool_id: toolId, method, args });
}

// ---------------------------------------------------------------- draft card

function renderDraft(conflicts = [], alternatives = []) {
  $("draft").hidden = !draft;
  if (!draft) return;
  $("d-title").textContent = draft.title;
  $("d-date").textContent = formatDate(draft.date);
  $("d-time").textContent = `${draft.start_time} – ${endTime(draft.start_time, draft.duration_minutes)}`;
  $("d-duration").textContent = `${draft.duration_minutes} min`;

  const note = $("d-note");
  const notes = [...(draft.warnings || [])];
  note.textContent = notes.join(" · ");
  note.hidden = notes.length === 0;

  const list = $("d-conflict-list");
  const chips = $("d-alternatives");
  list.replaceChildren();
  chips.replaceChildren();
  for (const c of conflicts) {
    const li = document.createElement("li");
    li.textContent = `${c.start_time} – ${endTime(c.start_time, c.duration_minutes)} ${c.title}`;
    list.append(li);
  }
  for (const alt of alternatives) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = alt.start_time;
    btn.title = alt.reason;
    btn.addEventListener("click", () => {
      draft.start_time = alt.start_time;
      renderDraft();
      setStatus(`Moved to ${alt.start_time}. Save when ready.`);
    });
    chips.append(btn);
  }
  $("d-conflicts").hidden = conflicts.length === 0;
}

async function plan(event) {
  event.preventDefault();
  const text = $("text").value.trim();
  if (!text) return;
  $("plan").disabled = true;
  setStatus("Reading your request…");
  try {
    const result = await call("plan_event", { text, today: isoDate(new Date()), timezone });
    draft = { ...result.event };
    renderDraft(result.conflicts, result.alternatives);
    setStatus(
      result.status === "conflict"
        ? "That time is taken. Pick an open time or save anyway."
        : "That time is free. Save it to your calendar?",
    );
  } catch (error) {
    setStatus(`Could not read that request: ${describeError(error)}`, true);
  } finally {
    $("plan").disabled = false;
  }
}

async function save() {
  if (!draft) return;
  $("save").disabled = true;
  try {
    const result = await call("save_event", {
      title: draft.title,
      date: draft.date,
      start_time: draft.start_time,
      duration_minutes: draft.duration_minutes,
      participants: draft.participants || "",
    });
    if (!result.saved) {
      renderDraft(result.conflicts, result.alternatives);
      setStatus("That time is taken now. Pick an open time.", true);
      return;
    }
    draft = null;
    renderDraft();
    $("text").value = "";
    setStatus(`Saved “${result.event.title}”.`);
    await loadWeek();
  } catch (error) {
    setStatus(`Could not save: ${describeError(error)}`, true);
  } finally {
    $("save").disabled = false;
  }
}

// ---------------------------------------------------------------- week list

async function loadWeek() {
  const start = new Date();
  const result = await call("list_events", {
    start_date: isoDate(start),
    end_date: isoDate(addDays(start, 6)),
  });
  const week = $("week");
  week.replaceChildren();
  for (const ev of result.events) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    const when = document.createElement("span");
    when.className = "when";
    when.textContent = `${formatDate(ev.date)} ${ev.start_time}`;
    label.append(when, document.createTextNode(ev.title));
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "Delete";
    del.setAttribute("aria-label", `Delete ${ev.title}`);
    del.addEventListener("click", async () => {
      del.disabled = true;
      try {
        await call("delete_event", { date: ev.date, event_id: ev.id });
        await loadWeek();
      } catch (error) {
        del.disabled = false;
        setStatus(`Could not delete: ${describeError(error)}`, true);
      }
    });
    li.append(label, del);
    week.append(li);
  }
  $("week-empty").hidden = result.events.length > 0;
}

// ---------------------------------------------------------------- boot

async function main() {
  toolId = window.__ANNA_TOOL_IDS__?.[TOOL_REF];
  if (!toolId) {
    throw new Error("Missing tool ID mapping. Open the app through anna-app dev or the Anna platform.");
  }
  anna = await AnnaAppRuntime.connect();
  $("ask").addEventListener("submit", plan);
  $("save").addEventListener("click", save);
  $("discard").addEventListener("click", () => {
    draft = null;
    renderDraft();
    setStatus("Draft discarded.");
  });
  $("plan").disabled = false;
  setStatus("Ready.");
  await loadWeek();
}

main().catch((error) => setStatus(describeError(error), true));
