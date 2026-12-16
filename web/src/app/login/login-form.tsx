"use client";

import { useState, useRef, useEffect, type FormEvent } from "react";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { createBrowserSupabase } from "../../lib/supabase/browser";
import { getDesktop } from "../../settings/desktop";
import styles from "./login.module.css";
import { afterSignIn, confirmAddress } from "./next";

const COPY = {
  notConfigured: "Sign-in isn’t set up yet. Ask your hive owner for help.",
  wrongCredentials: "That email and password don't match.",
  unreachable: "Couldn't reach the server. Try again.",
  linkFailed:
    "We couldn’t send a link. Check the email address and try again in a few minutes.",
  linkExpired:
    "That link expired or was already used. Request a new link and open it in this browser.",
  invited: "First time here? Open the invitation in your email.",
};

export function LoginForm({
  configured,
  linkExpired,
  next = "/",
}: {
  configured: boolean;
  linkExpired: boolean;
  /** Where to go once signed in: a path on this site, checked again before it is followed. */
  next?: string;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(
    linkExpired ? COPY.linkExpired : null,
  );
  const [mode, setMode] = useState<"email" | "password" | "sent">("email");
  const [onMac, setOnMac] = useState(false);
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const sentTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // A browser sign-in link cannot complete a sign-in in the desktop window.
    if (getDesktop()) {
      setOnMac(true);
      setMode("password");
    }
  }, []);

  function switchMode(to: "password" | "email" | "sent") {
    setMode(to);
    setPassword("");
    setMessage(null);
    requestAnimationFrame(() => {
      if (to === "sent") sentTitle.current?.focus();
      else if (to === "password" && email.trim())
        passwordField.current?.focus();
      else emailField.current?.focus();
    });
  }

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (!configured || busy) return;
    if (mode !== "password") return emailLink();
    setBusy(true);
    setMessage(null);
    try {
      const { error } = await createBrowserSupabase().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        // supabase-js returns a network failure as an error rather than throwing it.
        setMessage(
          isAuthRetryableFetchError(error)
            ? COPY.unreachable
            : COPY.wrongCredentials,
        );
        setBusy(false);
        return;
      }
      window.location.assign(afterSignIn(next));
    } catch {
      setMessage(COPY.unreachable);
      setBusy(false);
    }
  }

  async function emailLink() {
    if (!configured || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const { error } = await createBrowserSupabase().auth.signInWithOtp({
        email: email.trim(),
        options: {
          shouldCreateUser: false,
          emailRedirectTo: confirmAddress(window.location.origin, next),
        },
      });
      if (error) setMessage(COPY.linkFailed);
      else switchMode("sent");
    } catch {
      setMessage(COPY.linkFailed);
    }
    setBusy(false);
  }

  const consent = next.startsWith("/oauth/consent");
  const forJoin = next === "/join";
  const withPassword = mode === "password";
  return (
    <form className={styles.form} onSubmit={signIn}>
      {mode === "sent" ? (
        <>
          <h2 className={styles.heading} tabIndex={-1} ref={sentTitle}>
            Check your email
          </h2>
          <p className={styles.status}>
            We sent a sign-in link to <strong>{email.trim()}</strong>. Open the
            latest link in this same browser
            {forJoin
              ? " to see your invitations"
              : consent
                ? " to continue connecting your app"
                : ""}
            .
          </p>
          <button
            className={styles.quiet}
            type="button"
            disabled={busy}
            onClick={() => switchMode("email")}
          >
            Change email
          </button>
          <button className={styles.quiet} type="submit" disabled={busy}>
            {busy ? "Sending…" : "Send another link"}
          </button>
          <p className={styles.hint}>
            No email? Check your spam folder and wait a minute before requesting
            another link.
          </p>
        </>
      ) : (
        <>
          <h2 className={styles.heading}>
            {forJoin
              ? "Find your invitation"
              : consent
                ? "Sign in to connect your app"
                : "Sign in"}
          </h2>
          {forJoin && (
            <p className={styles.status}>
              Use the invited address to see your invitations.
            </p>
          )}
          <label className={styles.field}>
            <span className={styles.label}>Email</span>
            <input
              ref={emailField}
              className={styles.input}
              type="email"
              name="email"
              autoComplete="email"
              required
              readOnly={busy}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {withPassword && (
            <label className={styles.field}>
              <span className={styles.label}>Password</span>
              <input
                ref={passwordField}
                className={styles.input}
                type="password"
                name="password"
                autoComplete="current-password"
                required
                readOnly={busy}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}
          <button
            className={styles.primary}
            type="submit"
            disabled={busy || !configured}
          >
            {withPassword
              ? busy
                ? "Signing in…"
                : "Sign in"
              : busy
                ? "Sending…"
                : "Email me a link"}
          </button>
          {!onMac && (
            <button
              className={styles.quiet}
              type="button"
              onClick={() => switchMode(withPassword ? "email" : "password")}
              disabled={busy}
            >
              {withPassword
                ? "Forgot password? Use an email link"
                : "Use a password"}
            </button>
          )}
          {onMac ? (
            <p className={styles.hint}>
              To set a password, sign in to Hive Mind in your browser and choose
              Set or change password in your account menu.
            </p>
          ) : withPassword ? (
            <p className={styles.hint}>
              After signing in by email, you can set or change your password in
              your account menu.
            </p>
          ) : (
            !forJoin &&
            !consent && <p className={styles.hint}>{COPY.invited}</p>
          )}
        </>
      )}
      <p className={styles.status} role="status">
        {message ?? (!configured ? COPY.notConfigured : null)}
      </p>
    </form>
  );
}
