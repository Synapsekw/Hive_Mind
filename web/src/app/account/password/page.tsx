"use client";
import { useState } from "react";
import { AccessFrame } from "../../login/AccessFrame";
import s from "../../login/login.module.css";
import { createBrowserSupabase } from "../../../lib/supabase/browser";
import { setVerifiedPassword } from "./update";
import { checkPassword } from "../../../join/rules";
import { passwordMessage } from "../../../join/text";
export default function AccountPassword() {
  const [sent, setSent] = useState(false),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false),
    [message, say] = useState("");
  async function request() {
    setBusy(true);
    try {
      const { error } = await createBrowserSupabase().auth.reauthenticate();
      if (error) throw error;
      setSent(true);
      say("Check your account email for the verification code.");
    } catch {
      say(
        "Couldn’t send a code. Check your sign-in and try again in a minute.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <AccessFrame title="Set or change password">
      <form
        className={s.form}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!sent || busy || done) return;
          const form = new FormData(e.currentTarget),
            fault = checkPassword(form.get("password"), form.get("repeat"));
          if (fault) {
            say(passwordMessage(fault));
            return;
          }
          setBusy(true);
          const ok = await setVerifiedPassword(form, (value) =>
            createBrowserSupabase().auth.updateUser(value),
          );
          setBusy(false);
          setDone(ok);
          say(
            ok
              ? "Password saved. You can sign in on your Mac."
              : "Couldn’t save. Check the code or request a new one.",
          );
        }}
      >
        <h2>Set or change password</h2>
        {!done && (
          <>
            <p>
              Email links open in a browser. Use your email and password to sign
              in on the Mac app.
            </p>
            {sent && (
              <>
                <label className={s.field}>
                  Verification code
                  <input
                    name="code"
                    required
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    className={s.input}
                  />
                </label>
                <label className={s.field}>
                  New password · at least 10 characters
                  <input
                    type="password"
                    required
                    name="password"
                    autoComplete="new-password"
                    className={s.input}
                  />
                </label>
                <label className={s.field}>
                  Repeat password
                  <input
                    type="password"
                    required
                    name="repeat"
                    autoComplete="new-password"
                    className={s.input}
                  />
                </label>
                <button disabled={busy} className={s.primary}>
                  Save password
                </button>
              </>
            )}
            <button
              type="button"
              className={sent ? s.quiet : s.primary}
              disabled={busy}
              onClick={request}
            >
              {sent ? "Send a new code" : "Email a verification code"}
            </button>
          </>
        )}
        <p role="status" className={s.status}>
          {message}
        </p>
        <a className={s.quiet} href="/">
          Back to map
        </a>
      </form>
    </AccessFrame>
  );
}
