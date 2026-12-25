import type { GatewayEvent } from "@cocoon/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHttpClient, fileNameOf, warningsOf } from "./http.js";
import { askToJoin, createPageSession } from "./session.js";
import type { CocoonClient } from "./types.js";

const answers = vi.fn<typeof fetch>();
const signedOut = vi.fn();
const make = () => createHttpClient({ base: "http://127.0.0.1:47610", token: () => "tok", onSignedOut: signedOut });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  answers.mockReset();
  signedOut.mockReset();
  vi.stubGlobal("fetch", answers);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

describe("requests", () => {
  it("carries the token in a header, never in the address", async () => {
    answers.mockResolvedValue(json(200, []));
    await make().sessions("été & co");
    const [url, init] = answers.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:47610/api/sessions?q=%C3%A9t%C3%A9+%26+co");
    expect(init?.headers).toMatchObject({ authorization: "Bearer tok" });
  });

  it("gives the words and the document of an error", async () => {
    answers.mockResolvedValue(json(409, { error: { code: "stale", message: { en: "Changed", fr: "Modifié" }, doc: { id: "d" } } }));
    await expect(make().applyOps("d", 1, [])).rejects.toMatchObject({ code: "stale", words: { fr: "Modifié" }, doc: { id: "d" } });
  });

  it("says offline when nothing answers, and signs out on 401", async () => {
    answers.mockRejectedValueOnce(new TypeError("network"));
    await expect(make().state()).rejects.toMatchObject({ code: "offline" });
    answers.mockResolvedValueOnce(new Response("", { status: 401 }));
    await expect(make().state()).rejects.toMatchObject({ code: "not_signed_in" });
    expect(signedOut).toHaveBeenCalledOnce();
  });

  it("accepts an answer without a body", async () => {
    answers.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(make().revokeGrant("a/b")).resolves.toBeUndefined();
    expect(answers.mock.calls[0][0]).toContain("/api/grants/a%2Fb");
  });

  it("reads the file name with its accents", () => {
    expect(fileNameOf(`attachment; filename="Resume.docx"; filename*=UTF-8''R%C3%A9sum%C3%A9.docx`, "x")).toBe("Résumé.docx");
    expect(fileNameOf(`attachment; filename="a.pdf"`, "x")).toBe("a.pdf");
    expect(fileNameOf(null, "x")).toBe("x");
  });

  it("reads what a downloaded file could not take, and nothing from a header that is not one", () => {
    expect(warningsOf(encodeURIComponent(JSON.stringify(["Une image n’a pas pu être ajoutée."])))).toEqual(["Une image n’a pas pu être ajoutée."]);
    expect([warningsOf(null), warningsOf("%E0%"), warningsOf("true")]).toEqual([[], [], []]);
  });
});

describe("events", () => {
  it("joins cut pieces, comes back after an end and says there was a gap", async () => {
    vi.useFakeTimers();
    const stream = (pieces: string[]) => {
      const encoder = new TextEncoder();
      return new Response(new ReadableStream({
        start(control) {
          for (const piece of pieces) control.enqueue(encoder.encode(piece));
          control.close();
        },
      }));
    };
    answers.mockResolvedValueOnce(stream([": hi\n\ndata: {\"type\":\"pi", "ng\",\"at\":\"é\"}\n", "\n"]));
    answers.mockResolvedValueOnce(stream(["data: {\"type\":\"hello\",\"at\":\"2\"}\r\n\r\n"]));
    answers.mockImplementation(() => new Promise(() => undefined));
    const [events, links, gap] = [[] as GatewayEvent[], [] as string[], vi.fn()];
    const stop = make().events((event) => events.push(event), (link) => links.push(link), gap);
    await vi.advanceTimersByTimeAsync(100);
    expect(events).toEqual([{ type: "ping", at: "é" }]);
    expect(gap).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(events).toHaveLength(2);
    expect(gap).toHaveBeenCalledOnce();
    expect(links).toEqual(["on", "off", "on", "off"]);
    stop();
  });

  it("stops for good when the token is refused", async () => {
    vi.useFakeTimers();
    answers.mockResolvedValue(new Response("", { status: 401 }));
    make().events(() => undefined, () => undefined, () => undefined);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(answers).toHaveBeenCalledOnce();
    expect(signedOut).toHaveBeenCalledOnce();
  });
});

describe("page session", () => {
  const hello = (token: string) => ({ hello: vi.fn(async () => ({ token, device: {} })) }) as unknown as CocoonClient;

  it("takes the key out of the address and keeps the token", async () => {
    history.replaceState(null, "", "/#k=once&s=s_1");
    const page = createPageSession("phone", "Phone");
    expect(location.hash).toBe("#/s/s_1");
    expect(await page.start(hello("t1"))).toBe("in");
    expect(localStorage.length).toBe(1);
    expect(createPageSession("phone", "Phone").token()).toBe("t1");
  });

  it("is out without a key or a token", async () => {
    history.replaceState(null, "", "/#/settings");
    expect(await createPageSession("browser", "Safari").start(hello("t"))).toBe("out");
    expect(location.hash).toBe("#/settings");
  });

  it("asks for Word until someone says yes", async () => {
    const states = [{ status: "waiting" }, { status: "accepted", token: "w", device: {} }];
    const asked = { ask: async () => ({ id: "1", secret: "s", code: "4821" }), askState: async () => states.shift() } as unknown as CocoonClient;
    const onCode = vi.fn();
    expect(await askToJoin(asked, { kind: "word", name: "Word", onCode, everyMs: 1 })).toMatchObject({ token: "w" });
    expect(onCode).toHaveBeenCalledWith("4821");
  });
});
