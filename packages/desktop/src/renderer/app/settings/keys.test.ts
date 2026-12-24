import { describe, expect, it } from "vitest";
import { matchKeys } from "@cocoon/kit";
import { keysOf, refusalOf, takenBy, type Pressed } from "./keys.js";

const press = (values: Partial<Pressed>): Pressed => ({ key: "", code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...values });

describe("keys", () => {
  it("writes a press as the shortcuts are written, and the kit reads it back", () => {
    const cases: Array<[Partial<Pressed>, string]> = [
      [{ key: "z", code: "KeyZ", metaKey: true, shiftKey: true }, "Mod+Shift+Z"],
      [{ key: "π", code: "KeyP", altKey: true }, "Alt+P"],
      [{ key: "!", code: "Digit1", metaKey: true, shiftKey: true }, "Mod+Shift+1"],
      [{ key: " ", code: "Space", altKey: true }, "Alt+Space"],
      [{ key: "Enter", code: "Enter" }, "Enter"],
    ];
    for (const [values, keys] of cases) {
      expect(keysOf(press(values), true)).toBe(keys);
      expect(matchKeys(press(values), keys, true)).toBe(true);
    }
    expect(keysOf(press({ key: "s", code: "KeyS", ctrlKey: true }), false)).toBe("Mod+S");
  });

  it("waits while only modifiers are down", () => {
    expect(keysOf(press({ key: "Shift", code: "ShiftLeft", shiftKey: true }), true)).toBeNull();
  });

  it("refuses bare letters, and what the computer or the text keeps", () => {
    expect(refusalOf("save", "S")).toBe("alone");
    expect(refusalOf("save", "Shift+S")).toBe("alone");
    expect(refusalOf("save", "Enter")).toBe("alone");
    expect(refusalOf("save", "Mod+C")).toBe("reserved");
    expect(refusalOf("send", "Shift+Enter")).toBe("reserved");
    expect(refusalOf("send", "Enter")).toBeNull();
    expect(refusalOf("save", "Mod+Shift+S")).toBeNull();
  });

  it("finds the other act that has the keys", () => {
    expect(takenBy({ save: "Mod+S", open: "Mod+O" }, "open", "Mod+S")).toBe("save");
    expect(takenBy({ save: "Mod+S", open: "Mod+O" }, "save", "Mod+S")).toBeNull();
  });
});
