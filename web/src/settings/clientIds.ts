// Public Supabase OAuth clients only. Keep the registered development values scoped to
// their own project (docs/hosted-db-bringup.md). A missing ID elsewhere needs the owner.
import { isUuid } from "../app/vault/validate";

export type RemoteApp = "Claude" | "ChatGPT";
export type ClientIds = Record<RemoteApp, string | null>;

export function clientIds(
  project?: string,
  claude?: string,
  chatGPT?: string,
): ClientIds {
  const dev =
    project?.replace(/\/$/, "") === "https://tokyttkztrkjvkaksdnh.supabase.co";
  function id(value: string | undefined, fallback: string) {
    const candidate = value?.trim() || (dev ? fallback : null);
    return isUuid(candidate) ? candidate : null;
  }
  return {
    Claude: id(claude, "c5b56322-1148-4076-bee7-5f918cd44656"),
    ChatGPT: id(chatGPT, "6cfa3723-978c-4a2c-8398-8a91dc610584"),
  };
}
