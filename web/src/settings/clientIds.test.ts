import { expect, it } from "vitest";
import { clientIds } from "./clientIds";
const dev = "https://tokyttkztrkjvkaksdnh.supabase.co";
it("only offers the known public IDs for the registered development project", () => {
  expect(clientIds(dev + "/")).toEqual({
    Claude: "c5b56322-1148-4076-bee7-5f918cd44656",
    ChatGPT: "6cfa3723-978c-4a2c-8398-8a91dc610584",
  });
  expect(clientIds(dev + ".invalid")).toEqual({ Claude: null, ChatGPT: null });
  expect(clientIds(undefined)).toEqual({ Claude: null, ChatGPT: null });
});
it("uses configured public client IDs and drops malformed values", () => {
  const uuid = "00000000-0000-4000-8000-000000000004";
  expect(clientIds(dev, " " + uuid + " ", "not-a-public-id")).toEqual({
    Claude: uuid,
    ChatGPT: null,
  });
  expect(clientIds("https://other.example", "", uuid)).toEqual({
    Claude: null,
    ChatGPT: uuid,
  });
});
