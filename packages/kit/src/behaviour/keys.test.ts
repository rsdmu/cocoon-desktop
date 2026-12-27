import { describe, expect, it } from "vitest";
import { ariaKeys, isComposing, matchKeys, showKeys } from "./keys.js";

const press = (key: string, held: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}, code?: string) => ({
  key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held,
});

describe("keys", () => {
  it("are shown as the computer writes them", () => {
    expect(showKeys("Mod+S", { mac: true })).toBe("⌘S");
    expect(showKeys("Mod+Shift+Z", { mac: false, french: true })).toBe("Ctrl+Maj+Z");
    expect(showKeys("Meta+Z Control+Z", { mac: false })).toBe("Ctrl+Z");
    expect(showKeys("Escape", { mac: false, french: true })).toBe("Échap");
    expect(ariaKeys("Mod+S", false)).toBe("Control+S");
  });

  it("match only with the same modifiers", () => {
    expect(matchKeys(press("s", { metaKey: true }), "Mod+S", true)).toBe(true);
    expect(matchKeys(press("s", { ctrlKey: true }), "Mod+S", true)).toBe(false);
    expect(matchKeys(press("s", { ctrlKey: true }), "Mod+S", false)).toBe(true);
    expect(matchKeys(press("Z", { metaKey: true, shiftKey: true }), "Mod+Z", true)).toBe(false);
    expect(matchKeys(press("Z", { metaKey: true, shiftKey: true }), "Mod+Shift+Z", true)).toBe(true);
    expect(matchKeys(press("Enter", { shiftKey: true }), "Enter", true)).toBe(false);
  });

  it("take a sign however the keyboard makes it, and a letter changed by Alt", () => {
    expect(matchKeys(press("/", { shiftKey: true }), "/", false)).toBe(true);
    expect(matchKeys(press("+", { metaKey: true, shiftKey: true }), "Mod++", true)).toBe(true);
    expect(matchKeys(press("ß", { altKey: true }, "KeyS"), "Alt+S", true)).toBe(true);
  });

  it("take the place of a letter that is not Latin, and never the place of one that is", () => {
    expect(matchKeys(press("ы", { ctrlKey: true }, "KeyS"), "Mod+S", false)).toBe(true);
    expect(matchKeys(press("σ", { metaKey: true }, "KeyS"), "Mod+S", true)).toBe(true);
    // The A of a French keyboard stands where others have Q.
    expect(matchKeys(press("a", { ctrlKey: true }, "KeyQ"), "Mod+Q", false)).toBe(false);
    expect(matchKeys(press("a", { ctrlKey: true }, "KeyQ"), "Mod+A", false)).toBe(true);
  });

  it("belong to the word being composed, until the Enter that chose it in Safari", () => {
    expect(isComposing({ isComposing: true, keyCode: 13 })).toBe(true);
    expect(isComposing({ isComposing: false, keyCode: 229 })).toBe(true);
    expect(isComposing({ isComposing: false, keyCode: 13 })).toBe(false);
  });
});
