"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ClientIds, RemoteApp } from "./clientIds";
import s from "./settings.module.css";
import g from "./setup.module.css";

const apps = {
  Claude: {
    link: "https://claude.ai/customize/connectors",
    detail: "Add a connector on the web or desktop",
  },
  ChatGPT: {
    link: "https://chatgpt.com/plugins",
    detail: "Add a plugin with help from your hive owner",
  },
} as const;

export function AgentSetup({
  clients,
  hiveName,
  onCancel,
  children,
}: {
  clients: ClientIds;
  hiveName: string;
  onCancel: () => void;
  children: ReactNode;
}) {
  const [choice, choose] = useState<RemoteApp | "local" | null>(null);
  if (choice === "local") return children;
  if (choice)
    return (
      <Steps
        app={choice}
        clientId={clients[choice]}
        hiveName={hiveName}
        onBack={() => choose(null)}
        onCancel={onCancel}
      />
    );
  return (
    <div className={g.setup}>
      <h2 className={g.title}>Which AI do you use?</h2>
      <p>
        Connect an app to read your accessible notes and approved documents. It
        can save new notes privately in a workspace you choose.
      </p>
      <div className={g.choices}>
        {(["Claude", "ChatGPT"] as const).map((app) => (
          <button
            key={app}
            type="button"
            autoFocus={app === "Claude"}
            aria-describedby={"setup-" + app}
            className={g.choice}
            onClick={() => choose(app)}
          >
            <strong>{app}</strong>
            <span id={"setup-" + app}>{apps[app].detail}</span>
          </button>
        ))}
      </div>
      <div className={g.foot}>
        <button
          className={g.textButton}
          type="button"
          onClick={() => choose("local")}
        >
          Advanced · Local token
        </button>
        <button type="button" className={s.secondary} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function Copy({
  what,
  value,
  prose = false,
}: {
  what: string;
  value: string;
  prose?: boolean;
}) {
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus(null), 2200);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  return (
    <div className={g.copy}>
      {value && (prose ? <span>{value}</span> : <code>{value}</code>)}
      <button
        className={s.secondary}
        type="button"
        aria-label={"Copy " + what}
        onClick={copy}
        disabled={!value}
      >
        <span role="status">
          {status === "copied" ? "Copied" : prose ? "Copy " + what : "Copy"}
        </span>
      </button>
      {status === "failed" && (
        <span role="alert">Select the text above and copy it manually.</span>
      )}
    </div>
  );
}

// Mounted only after the person chooses an app, so the browser origin is available.
function AddApp({ app, skip }: { app: RemoteApp; skip: () => void }) {
  const server = window.location.origin + "/mcp";
  return (
    <>
      <p>
        <a href={apps[app].link} target="_blank" rel="noopener noreferrer">
          Open {app} {app === "Claude" ? "Connectors" : "Plugins"} ↗
        </a>{" "}
        in another tab.
      </p>
      {app === "Claude" ? (
        <p>
          Choose <strong>+ Add</strong>, then{" "}
          <strong>Add custom connector</strong>.
        </p>
      ) : (
        <p>
          Choose <strong>+</strong>, then <strong>Add custom MCP server</strong>
          . Set authentication to <strong>OAuth</strong>.
        </p>
      )}
      <div className={g.field}>
        Name
        <Copy what="name" value="Hive Mind" />
      </div>
      <div className={g.field}>
        Server URL
        <Copy what="server URL" value={server} />
      </div>
      <p className={g.hint}>
        If you can’t add a {app === "Claude" ? "connector" : "server"}, ask your{" "}
        {app} admin about access.
      </p>
      <p className={g.hint}>
        Already connected Hive Mind?{" "}
        <button className={g.skip} type="button" onClick={skip}>
          Skip to the check
        </button>
      </p>
    </>
  );
}

// The callback is different per ChatGPT account. Keep it in this dialog only.
// Never include a query, fragment or another origin in the message.
function Callback() {
  const [address, setAddress] = useState("");
  const url = address.trim();
  const valid =
    /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]+$/.test(url);
  const message = valid
    ? "Please register my ChatGPT callback URL for Hive Mind and let me know when it’s ready. " +
      url
    : "";
  return (
    <>
      <p>
        In <strong>Advanced OAuth settings</strong>, choose{" "}
        <strong>User-Defined OAuth Client</strong>. Copy the{" "}
        <strong>Callback URL</strong> ChatGPT shows for your account.
      </p>
      <label className={g.field}>
        Callback URL
        <input
          className={s.input}
          type="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://chatgpt.com/connector/oauth/…"
          maxLength={512}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          aria-invalid={!!url && !valid}
        />
      </label>
      {url && !valid && (
        <p role="alert">
          Use only the ChatGPT callback URL, without any extra text.
        </p>
      )}
      <Copy key={message} what="message for owner" value={message} prose />
      <p>
        Send this message to your hive owner and wait for confirmation. If
        they’ve already registered your URL, continue now.
      </p>
      <p className={g.hint}>
        If ChatGPT says <code>invalid redirect_uri</code>, ask the owner to
        check that the registered URL matches exactly.
      </p>
    </>
  );
}

function Approve({
  app,
  clientId,
  hiveName,
}: {
  app: RemoteApp;
  clientId: string | null;
  hiveName: string;
}) {
  return (
    <>
      {app === "Claude" ? (
        <p>
          Select <strong>OAuth</strong> and{" "}
          <strong>Your own OAuth client</strong>. Some versions put the client
          ID under <strong>Advanced settings</strong>.
        </p>
      ) : (
        <p>
          Wait for ChatGPT to finish discovering OAuth settings before pasting
          the ID.
        </p>
      )}
      {clientId ? (
        <div className={g.field}>
          OAuth client ID
          <Copy what="client ID" value={clientId} />
        </div>
      ) : (
        <p>
          Ask your hive owner for the public {app} OAuth client ID and paste it
          into <strong>OAuth client ID</strong>.
        </p>
      )}
      <p>
        Leave the client secret empty.{" "}
        {app === "Claude" ? (
          <>
            Choose <strong>Add</strong>, then <strong>Connect</strong>.
          </>
        ) : (
          <>
            Set token endpoint authentication to <strong>none</strong>. Under{" "}
            <strong>Default scopes</strong>, select only <code>email</code> and{" "}
            <code>offline_access</code>. Turn <strong>OIDC enabled</strong> off.
          </>
        )}
      </p>
      {app === "ChatGPT" && (
        <p>
          Review the notice, choose <strong>Create as a plugin</strong>, then{" "}
          <strong>Continue to Hive Mind</strong>.
        </p>
      )}
      <p>
        Sign in to Hive Mind if asked. Check the app and return address. Choose{" "}
        <strong>{hiveName}</strong> and your workspace, then{" "}
        <strong>Approve</strong>.
      </p>
      <p className={g.hint}>
        Using an email link? Continue in the tab it opens.
      </p>
    </>
  );
}

export function CheckPrompts({ write = false }: { write?: boolean }) {
  return (
    <>
      <p>In a chat with Hive Mind enabled, paste this message.</p>
      <Copy
        what="connection check"
        value="Use Hive Mind to run hive_overview and tell me just the name of my workspace."
        prose
      />
      <p>Try an approved document after checking your workspace.</p>
      <Copy
        what="approved document prompt"
        value="Use Hive Mind to find my most recently approved document with hive_search_documents. Read it using hive_read_document and its approval ID. Summarize it with the title, revision, date and source link. Flag partial text. If there is no approved document, tell me."
        prose
      />
      {write && (
        <>
          <p>If the workspace is right, you can also test saving a note.</p>
          <Copy
            what="private note prompt"
            value="Use Hive Mind to create a new private note called “My first Hive note” with the text “Setup worked.” Keep any existing notes intact, then read the new note back to me."
            prose
          />
        </>
      )}
    </>
  );
}

function Steps({
  app,
  clientId,
  hiveName,
  onBack,
  onCancel,
}: {
  app: RemoteApp;
  clientId: string | null;
  hiveName: string;
  onBack: () => void;
  onCancel: () => void;
}) {
  const [position, step] = useState<number | "skip">(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const pages =
    app === "Claude"
      ? ["add", "approve", "check"]
      : ["add", "callback", "approve", "check"];
  const index = position === "skip" ? pages.length - 1 : position;
  const at = pages[index];
  useEffect(() => {
    heading.current?.focus();
    heading.current?.closest('[role="dialog"]')?.scrollTo(0, 0);
  }, [index]);
  return (
    <div className={g.setup}>
      <div className={g.progress}>
        <span>
          {app} · Step {index + 1} of {pages.length}
        </span>
        <span className={g.line} aria-hidden="true">
          {pages.map((page, i) => (
            <i key={page} data-active={i <= index || undefined} />
          ))}
        </span>
      </div>
      <h2 className={g.title} ref={heading} tabIndex={-1}>
        {at === "add"
          ? "Add Hive Mind"
          : at === "callback"
            ? "Ask your hive owner"
            : at === "approve"
              ? "Approve the connection"
              : "Try it in " + app}
      </h2>
      {at === "add" && <AddApp app={app} skip={() => step("skip")} />}
      {at === "callback" && <Callback />}
      {at === "approve" && (
        <Approve app={app} clientId={clientId} hiveName={hiveName} />
      )}
      {at === "check" && (
        <>
          <CheckPrompts write />
          <p className={g.hint}>
            After the first reply, check for <strong>Verified</strong> beside
            your app. If the workspace is wrong, revoke the connection and start
            again.
          </p>
        </>
      )}
      <div className={g.foot}>
        <button type="button" className={g.textButton} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={s.secondary}
          onClick={() =>
            index === 0 ? onBack() : step(position === "skip" ? 0 : index - 1)
          }
        >
          Back
        </button>
        {at === "check" ? (
          <button
            type="button"
            className={s.primary}
            onClick={() => location.reload()}
          >
            Check connection
          </button>
        ) : (
          <button
            type="button"
            className={s.primary}
            onClick={() => step(index + 1)}
          >
            Next
          </button>
        )}
      </div>
    </div>
  );
}
