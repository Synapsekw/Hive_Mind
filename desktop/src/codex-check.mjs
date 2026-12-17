import { spawn } from "node:child_process";
import { hash } from "../../scripts/mac-capture/queue.mjs";

export function eligible(t, folder, id) {
  return (
    t?.id === id &&
    t.sessionId === id &&
    t.cwd === folder &&
    t.source === "vscode" &&
    t.originator === "Codex Desktop" &&
    t.ephemeral === false &&
    t.parentThreadId === null &&
    t.attachedToThreadId === null &&
    t.forkedFromId === null &&
    t.threadSource == null
  );
}
export function matchTurn(e, t) {
  if (
    t?.id !== e.turn ||
    t.rootTurnId !== t.id ||
    t.status !== "completed" ||
    t.error !== null
  )
    return;
  const relevant = t.items.filter(
    (i) =>
      i.type === "userMessage" ||
      (i.type === "agentMessage" && i.phase === "final_answer"),
  );
  const [user, final] = relevant;
  if (
    relevant.length !== 2 ||
    user.type !== "userMessage" ||
    final.type !== "agentMessage" ||
    user.content.length !== 1 ||
    user.content[0].type !== "text"
  )
    return;
  const prompt = user.content[0].text,
    reply = final.text;
  if (
    [prompt, reply].some(
      (s) =>
        typeof s !== "string" || !s.trim() || Buffer.byteLength(s) > 256 * 1024,
    )
  )
    return;
  if (hash(prompt) === e.prompt && hash(reply) === e.reply)
    return { prompt, reply };
}

// Only look up the id emitted in this pilot. No directory-wide history scans,
// raw rollout parsing, Hive credentials or model turns in this child process.
export async function inspectCodex(exe, folder, e, signal) {
  if (!exe) throw Error("Codex is unavailable");
  const child = spawn(exe, ["app-server", "--stdio"], {
    cwd: folder,
    env: {
      HOME: process.env.HOME,
      PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
      USER: process.env.USER,
      TMPDIR: process.env.TMPDIR,
      LANG: "en_US.UTF-8",
    },
    stdio: ["pipe", "pipe", "ignore"],
    signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
  });
  let seq = 0,
    fail = () => {},
    response,
    rest = "",
    error;
  function stop() {
    error = Error("Codex check stopped");
    fail(error);
  }
  child.once("error", stop);
  child.once("exit", stop);
  child.stdin.on("error", stop);
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    rest += chunk;
    if (rest.length > 8 * 1024 * 1024) {
      stop();
      child.kill();
      return;
    }
    let i;
    while ((i = rest.indexOf("\n")) !== -1) {
      const line = rest.slice(0, i);
      rest = rest.slice(i + 1);
      try {
        const msg = JSON.parse(line);
        if (msg.id === seq && !msg.method) {
          if (msg.error) stop();
          else response(msg.result);
        }
      } catch {
        stop();
      }
    }
  });
  function send(method, params, id) {
    child.stdin.write(JSON.stringify({ method, params, id }) + "\n");
  }
  function request(method, params) {
    if (error) throw error;
    return new Promise((resolve, reject) => {
      fail = reject;
      response = resolve;
      send(method, params, ++seq);
    });
  }
  try {
    await request("initialize", {
      clientInfo: {
        name: "hive_preview",
        title: "Hive Mind Preview",
        version: "1.0.0",
      },
      capabilities: { experimentalApi: true },
    });
    send("initialized", {});
    const { data } = await request("thread/list", {
      cwd: folder,
      includedThreadIds: [e.chat],
      sourceKinds: ["vscode"],
      currentAccountOnly: true,
      useStateDbOnly: true,
      limit: 1,
    });
    if (!eligible(data[0], folder, e.chat)) return null;
    const turns = await request("thread/turns/list", {
      threadId: e.chat,
      limit: 20,
      itemsView: "summary",
      deferImages: true,
    });
    const turn = turns.data.find((t) => t.id === e.turn);
    if (!turn || turn.status === "inProgress") return undefined;
    return matchTurn(e, turn) || null;
  } finally {
    child.stdin.end();
    child.kill();
  }
}
