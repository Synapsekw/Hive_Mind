"use client";
import { useState, useEffect } from "react";
import { firstNote } from "../app/settings/membership";
import type { Agent } from "./types";
import s from "./settings.module.css";
export function RemoteGuide() {
  const [address, show] = useState("");
  useEffect(() => {
    show(location.origin + "/mcp");
  }, []);
  return (
    <details className={s.guide}>
      <summary>Connect Claude or ChatGPT</summary>
      <p>
        In Claude, add a custom connector. In ChatGPT, create a custom app in
        developer mode. Use this server address.
      </p>
      <code>{address}</code>
      <p>
        Sign in to Hive Mind, choose the right hive and workspace, then approve.
        Ask your agent to run <code>hive_overview</code>. Refresh Settings to
        check for Verified.
      </p>
      <p>For local tools that need a token, use the form below.</p>
    </details>
  );
}
export function ConnectionGuide({
  agent,
  hive,
}: {
  agent: Agent;
  hive: string;
}) {
  const [id, setId] = useState("");
  const [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  return (
    <details className={s.guide}>
      <summary>
        {agent.verifiedAt
          ? "Verified · Write a private note"
          : "Waiting for verification"}
      </summary>
      {agent.verifiedAt ? (
        saved ? (
          <p>
            Saved privately. <a href={"/vault?note=" + id}>Open in Vault</a> ·{" "}
            <a href={"/?note=" + id}>Show on map</a>
          </p>
        ) : (
          <div>
            <p>
              Write a note in this workspace. It starts private and will be
              attributed to you.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const body = String(
                  new FormData(e.currentTarget).get("body") ?? "",
                );
                if (!body.trim()) return;
                const key = id || crypto.randomUUID();
                setId(key);
                setBusy(true);
                const ok = await firstNote(
                  hive,
                  agent.workspaceId,
                  key,
                  body,
                ).catch(() => false);
                setFailed(!ok);
                setBusy(false);
                setSaved(ok);
              }}
            >
              <textarea
                required
                maxLength={4000}
                className={s.input}
                name="body"
                aria-label="Private note"
                placeholder="What should this workspace remember?"
              />
              <button disabled={busy} className={s.secondary}>
                {busy ? "Saving…" : "Save private note"}
              </button>
              {failed && (
                <p role="alert">
                  Couldn’t confirm the save. Check the workspace in Vault before
                  trying again.
                </p>
              )}
            </form>
          </div>
        )
      ) : (
        <>
          <p>
            Ask {agent.name} to run <code>hive_overview</code>. Check that it
            returns this workspace. If it’s wrong, revoke the connection and
            start again.
          </p>
          <button
            type="button"
            className={s.secondary}
            onClick={() => location.reload()}
          >
            Check connection
          </button>
        </>
      )}
    </details>
  );
}
