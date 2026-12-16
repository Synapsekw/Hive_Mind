import { redirect } from "next/navigation";

// Old bookmarks go through the same email verification as the Account menu.
export default async function JoinPasswordPage() {
  redirect("/account/password");
}
