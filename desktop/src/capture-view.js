import { ipcRenderer } from "electron";
import { SITE_ORIGIN } from "./site.ts";
import { isSyncPage } from "./sync-page.mjs";
import fragment from "./capture.html";
import styles from "./capture.css";

// The hosted Settings screen switches tabs in place. Wait for its Mac block
// (absent from server HTML) so React has hydrated the list before we insert.
function anchor() {
  if (!isSyncPage(SITE_ORIGIN, location.href)) return null;
  const tab = document.querySelector('#tab-sync[aria-selected="true"]');
  if (!tab || tab.closest("[inert], [hidden]")) return null;
  const section = document.querySelector(
    'main[aria-label="Settings"] #panel-sync[role="tabpanel"] > section[aria-labelledby="settings-sync"]',
  );
  if (!section || section.closest("[inert], [hidden]")) return null;
  if (!section.querySelector(":scope > div > h3, :scope > p")) return null;
  return section.querySelector(
    ':scope > ul[role="list"][aria-label="Sync keys"]',
  );
}

function watchSettings() {
  let view;
  function reconcile() {
    const list = anchor();
    if (view && (!list || view.list !== list || !view.host.isConnected)) {
      view.close();
      view = undefined;
    }
    if (!list) return;
    if (!view) view = mount(list);
    if (view.host.nextElementSibling !== list) list.before(view.host);
  }
  const observer = new MutationObserver(reconcile);
  function navigate() {
    observer.disconnect();
    if (location.pathname === "/settings") {
      observer.observe(document, {
        subtree: true,
        childList: true,
        attributeFilter: ["hidden", "inert", "aria-selected"],
      });
    }
    reconcile();
  }
  window.navigation.addEventListener("navigatesuccess", navigate);
  window.addEventListener("pageshow", navigate);
  navigate();
}
if (window.top === window && location.origin === SITE_ORIGIN) {
  window.addEventListener("DOMContentLoaded", watchSettings, { once: true });
}

function mount(list) {
  const host = document.createElement("div");
  host.setAttribute("data-hive-capture", "");
  const root = host.attachShadow({ mode: "closed" });
  // Only bundled markup here. Session state is rendered with textContent.
  root.innerHTML = fragment;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  root.adoptedStyleSheets = [sheet];
  list.before(host);
  const active = () =>
    host.isConnected && host.nextElementSibling === list && anchor() === list;
  const el = (id) => root.getElementById(id);
  const button = (act) => root.querySelector('[data-act="' + act + '"]');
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
    for (const b of root.querySelectorAll("button"))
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
    button("pause").hidden = !live && !s.autoResume;
    button("resume").hidden = live;
    show("new", !live && !s.autoResume);
    button("copy").hidden = button("claude").hidden = !live || !cow;
    button("copy").textContent = copied ? "Starter copied" : "Copy starter";
    button("next").hidden = !(live && exec && s.prompts === 1 && s.paired);
    button("note").hidden = !s.note;
    button("note").textContent = s.chats ? "Latest note" : "Open note";
    button("verify").disabled = !live || !!working || !s.prompts;
    el("guide").textContent =
      !live && s.autoResume
        ? "Automatic capture is on for this folder. Choose Pause to turn it off."
        : !live
          ? s.chats !== undefined
            ? "Resume to sync this project automatically when Hive Mind opens. Hooks still stage files locally while paused."
            : "Resume to check this folder now and whenever Hive Mind opens."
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
              ? "Check the turn count against your chats before verifying."
              : s.prompts || s.replies || s.files
                ? "Missing a prompt or final reply."
                : "Waiting for the first turn";
  }
  let revision = 0;
  function update(_event, state) {
    if (!active()) return;
    revision++;
    render(state);
  }
  async function request(action) {
    const stamp = ++revision;
    try {
      const next = await ipcRenderer.invoke(
        "capture:action",
        action,
        action === "verify" ? Number(el("turns").value) : undefined,
      );
      if (stamp === revision && active()) render(next);
    } catch {
      if (stamp !== revision || !active()) return;
      show("message", true);
      el("notice").textContent = "Couldn’t read capture status. Try again.";
      button("retry").hidden = false;
    }
  }
  root.addEventListener("click", (event) => {
    if (!event.isTrusted || !active()) return;
    const b = event.target.closest("button");
    if (!b || b.disabled || b.closest("[hidden]")) return;
    if (!current) {
      if (b === button("retry")) void request("status");
      return;
    }
    if (b.id === "new" || b.id === "back") {
      choosing = b.id === "new";
      render(current);
      return;
    }
    const action = b.dataset.act;
    if (action === "next") el("turns").value = "2";
    if (action === "copy") copied = true;
    if (["exec", "cowork", "codex", "resume"].includes(action))
      choosing = false;
    void request(action);
  });
  ipcRenderer.on("capture:update", update);
  void request("status");
  return {
    host,
    list,
    close() {
      revision++;
      ipcRenderer.removeListener("capture:update", update);
      host.remove();
    },
  };
}
