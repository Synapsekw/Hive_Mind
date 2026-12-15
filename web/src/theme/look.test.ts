import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOOK,
  formatLook,
  LOOK_COOKIE,
  parseLook,
  THEMES,
} from "./look";

describe("look", () => {
  it("is honey by default, in the cookie hive-look", () => {
    expect(DEFAULT_LOOK).toEqual({ theme: "honey" });
    expect(LOOK_COOKIE).toBe("hive-look");
  });

  it("lists the seven themes in order", () => {
    expect(THEMES.map((t) => t.id)).toEqual([
      "honey",
      "abyss",
      "ember",
      "aurora",
      "moonstone",
      "ultraviolet",
      "blueprint",
    ]);
  });

  it("reads a stored paper as honey, since paper is gone", () => {
    expect(parseLook("paper")).toEqual({ theme: "honey" });
  });

  it("falls back to the default when there is no value or a junk one", () => {
    expect(parseLook(undefined)).toEqual(DEFAULT_LOOK);
    expect(parseLook("")).toEqual(DEFAULT_LOOK);
    expect(parseLook("<script>alert(1)</script>")).toEqual(DEFAULT_LOOK);
    expect(parseLook("x".repeat(101))).toEqual(DEFAULT_LOOK);
  });

  it("reads a theme id", () => {
    expect(parseLook("abyss")).toEqual({ theme: "abyss" });
  });

  it("reads the first part of an old four-part value, and falls back if that theme is gone", () => {
    expect(parseLook("aurora.light.vivid.classic")).toEqual({
      theme: "aurora",
    });
    expect(parseLook("keystone.light.vivid.classic")).toEqual(DEFAULT_LOOK);
    expect(parseLook("hive.dark.tinted.theme")).toEqual(DEFAULT_LOOK);
  });

  it("formats a look as its theme id and reads it back", () => {
    expect(parseLook(formatLook({ theme: "ember" }))).toEqual({
      theme: "ember",
    });
  });
});
