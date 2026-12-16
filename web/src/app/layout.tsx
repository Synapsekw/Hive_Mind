import type { Metadata } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import { createServerSupabase } from "../lib/supabase/server";
import { AccountProvider } from "../shell/AccountContext";
import { ClosingBanner } from "../shell/ClosingBanner";
import { FoldProvider } from "../shell/FoldProvider";
import { HiveActionsProvider } from "../shell/HiveActions";
import { LookProvider } from "../shell/LookProvider";
import { FOLD_COOKIE, parseFold } from "../shell/fold";
import { LOOK_COOKIE, parseLook } from "../theme/look";
import { loadAccount, type Account } from "./account";
import { HiveChange } from "../shell/HiveChange";
import { cancelHiveDeletion, createHive, switchHive } from "./hives/actions";
import "./globals.css";

// Self-hosted variable fonts (latin, normal style), copied from @fontsource-variable/* with
// their licences beside them. No request to a font service at build or run time.
const geist = localFont({
  src: "./fonts/geist-latin-wght-normal.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-sans",
});
const mono = localFont({
  src: "./fonts/jetbrains-mono-latin-wght-normal.woff2",
  weight: "400 500",
  display: "swap",
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Hive Mind",
  description: "Shared memory for small expert teams.",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // The cookie is not trusted: only the checked theme id reaches the page.
  const jar = await cookies();
  const look = parseLook(jar.get(LOOK_COOKIE)?.value);
  // Restore the map inspector preference before first paint.
  const fold = parseFold(jar.get(FOLD_COOKIE)?.value);
  // The signed-in member for the rail. /login and /dev/* have no session: null there, and a
  // failure never breaks a page.
  let account: Account | null = null;
  try {
    account = await loadAccount(await createServerSupabase());
  } catch {
    account = null;
  }
  return (
    <html
      lang="en"
      className={`${geist.variable} ${mono.variable}`}
      data-theme={look.theme}
      data-rail={fold.rail}
      data-panel={fold.panel}
    >
      <body>
        <LookProvider initial={look}>
          <FoldProvider initial={fold}>
            <AccountProvider account={account}>
              <HiveActionsProvider
                actions={{ switchHive, createHive, cancelHiveDeletion }}
              >
                {/* Draws nothing unless the hive on show is being deleted. */}
                <ClosingBanner />
                <HiveChange />
                {children}
              </HiveActionsProvider>
            </AccountProvider>
          </FoldProvider>
        </LookProvider>
      </body>
    </html>
  );
}
