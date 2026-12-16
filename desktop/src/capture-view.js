const api = window.hiveCapture;
const el = (id) => document.getElementById(id);
const button = (act) => document.querySelector('[data-act="' + act + '"]');
const show = (name, on) => {
  el(name).hidden = !on;
};
let current,
  choosing = false,
  lastId,
  copied = false;
function render(s) {
  current = s;
  if (s.id !== lastId) {
    el("turns").value = "1";
    lastId = s.id;
    copied = false;
  }
  const live = !!s.active;
  const session = s.connected && !!s.id && (!choosing || live);
  const working = s.busy || s.connecting;
  show("setup", !s.connected);
  show("choose", s.connected && !session);
  show("session", session);
  show("previous", s.connected && !session && s.id);
  show("forget", s.connected && !live && !working);
  el("lamp").textContent = s.connecting
    ? "Connecting…"
    : s.busy
      ? s.busy + "…"
      : s.error
        ? "Needs attention"
        : live
          ? "Capturing"
          : s.connected
            ? s.id
              ? "Paused"
              : "Agent connected"
            : "Private preview";
  el("lamp").classList.toggle("live", live || !!s.busy);
  for (const b of document.querySelectorAll("button"))
    b.disabled = !!working && b.dataset.act !== "pause";
  button("exec").disabled = !!working || !s.installed;
  if (!s.installed)
    el("codexHint").textContent =
      "Install Codex and sign in to run the sample.";
  const msg = s.warning || s.error;
  show("message", !!msg);
  el("notice").textContent = msg || "";
  button("retry").hidden = !live;
  if (!session) return;
  const cow = s.client === "cowork",
    exec = s.client === "exec";
  el("name").textContent = cow
    ? "Claude Cowork"
    : exec
      ? "Codex test"
      : "Codex project";
  el("ref").textContent =
    (s.chats !== undefined
      ? s.chats + (s.chats === 1 ? " chat" : " chats")
      : cow
        ? "Assisted"
        : "Local") +
    " · " +
    s.id.slice(0, 8);
  for (const k of ["prompts", "replies", "files", "pending"])
    el(k).textContent = s[k];
  button("pause").hidden = !live;
  button("resume").hidden = live;
  show("new", !live);
  button("copy").hidden = button("claude").hidden = !live || !cow;
  button("copy").textContent = copied ? "Starter copied" : "Copy starter";
  button("next").hidden = !(live && exec && s.prompts === 1 && s.paired);
  button("note").hidden = !s.note;
  button("note").textContent = s.chats ? "Latest note ↗" : "Open note ↗";
  button("verify").disabled = !live || !!working || !s.prompts;
  el("guide").textContent = !live
    ? s.chats !== undefined
      ? "Resume to sync this project. Hooks still stage files locally while paused."
      : "Resume to check this folder for changes. A new session creates a separate folder."
    : cow
      ? "Copy the starter into a new Claude conversation and allow only its test folder. Claude writes the turns, so compare the counts with your chat."
      : exec
        ? "Codex creates mint.txt with 83. The follow-up changes it to 84 in the same conversation. Each run uses your Codex subscription."
        : "Start chats directly in this Codex project after reviewing its hooks. Each chat has a private note. Count turns across all chats.";
  el("counts").textContent = s.busy
    ? s.busy + "…"
    : s.issues || s.interrupts
      ? s.issues + " capture gaps · " + s.interrupts + " interruptions"
      : s.verified
        ? s.verified + " items verified in Hive"
        : s.pending
          ? "Waiting for delivery"
          : s.paired
            ? "Observed turns saved. Check the expected count."
            : s.prompts || s.replies || s.files
              ? "Missing a prompt or final reply."
              : "Waiting for the first turn";
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b || !current) return;
  if (b.id === "new" || b.id === "back") {
    choosing = b.id === "new";
    render(current);
    return;
  }
  const action = b.dataset.act;
  if (action === "next") el("turns").value = "2";
  if (action === "copy") copied = true;
  if (["exec", "cowork", "codex", "resume"].includes(action)) choosing = false;
  try {
    render(
      await api.act(
        action,
        action === "verify" ? Number(el("turns").value) : undefined,
      ),
    );
  } catch {
    show("message", true);
    el("notice").textContent = "Reopen Session capture and try again.";
  }
});
api.listen(render);
api.act("status").then(render);
