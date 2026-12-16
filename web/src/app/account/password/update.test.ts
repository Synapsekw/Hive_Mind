import { expect, it, vi } from "vitest";
import { setVerifiedPassword } from "./update";
it("requires a fresh code and matching passwords before calling Auth and never echoes a failure", async () => {
  const update = vi.fn().mockResolvedValue({ error: null });
  const pwd = "a-long-test-password";
  const form = new FormData();
  form.set("password", pwd);
  form.set("repeat", pwd);
  expect(await setVerifiedPassword(form, update)).toBe(false);
  form.set("code", " 123456 ");
  form.set("repeat", "bad");
  expect(await setVerifiedPassword(form, update)).toBe(false);
  expect(update).not.toHaveBeenCalled();
  form.set("repeat", pwd);
  expect(await setVerifiedPassword(form, update)).toBe(true);
  expect(update).toHaveBeenCalledWith({ password: pwd, nonce: "123456" });
  update.mockRejectedValue(new Error(pwd));
  expect(await setVerifiedPassword(form, update)).toBe(false);
});
