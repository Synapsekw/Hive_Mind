import { checkPassword } from "../../../join/rules";
export async function setVerifiedPassword(
  form: FormData,
  update: (value: {
    password: string;
    nonce: string;
  }) => Promise<{ error: unknown }>,
) {
  const code = form.get("code"),
    password = form.get("password");
  if (
    typeof code !== "string" ||
    !/^\d{6,10}$/.test(code.trim()) ||
    typeof password !== "string" ||
    checkPassword(password, form.get("repeat"))
  )
    return false;
  try {
    return !(await update({ password, nonce: code.trim() })).error;
  } catch {
    return false;
  }
}
