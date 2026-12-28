import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppState, type GatewayEvent, type VoiceStatus } from "@cocoon/shared";
import { startStore } from "../../client/store.js";
import type { CocoonClient } from "../../client/types.js";
import { loudness, wavOf } from "./sound.js";
import { VoiceSetup } from "./VoiceSetup.js";

vi.mock("./tap.worklet.js?url&no-inline", () => ({ default: "tap.js" }));
afterEach(cleanup);

it("tells how the download goes, why it stopped, and what is left", async () => {
  let emit: (event: GatewayEvent) => void = () => undefined;
  const voice: VoiceStatus = { state: "missing", bytes: 560e6, keptBytes: 0 };
  const cancelVoice = vi.fn(async () => voice);
  await startStore({
    cancelVoice, prepareVoice: vi.fn(async () => undefined),
    state: async () => ({ version: "1", settings: DEFAULT_SETTINGS, sessions: [], voice, me: { kind: "desktop" } }) as unknown as AppState,
    events: (onEvent: typeof emit) => {
      emit = onEvent;
      return () => undefined;
    },
  } as unknown as CocoonClient);
  render(<VoiceSetup onClose={() => undefined} />);
  const step = (phase: string | null, status: Partial<VoiceStatus> = {}, why?: string) => act(() => emit({
    type: "voice", status: { ...voice, ...status },
    progress: phase && { operation: "install", phase, bytesDownloaded: 28e7, totalBytes: 56e7, percent: 50, messageEn: "", messageFr: "", why },
  } as GatewayEvent));
  expect(screen.getByText(/0\.6 GB/)).toBeTruthy();
  step("downloading", { state: "downloading" });
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop" })));
  expect(cancelVoice).toHaveBeenCalled();
  step("error", {}, "network");
  step(null, { keptBytes: 26e7 });
  expect(screen.getByRole("alert").textContent).toContain("No internet");
  step("cancelled", { keptBytes: 26e7 });
  expect(screen.getByText(/0\.3 GB/)).toBeTruthy();
  step("done", { state: "ready" });
  expect(screen.queryByTestId("voice-missing")).toBeNull();
});

it("writes a WAV the gateway can read, and never louder than it can hold", async () => {
  const file = new FileReader();
  const read = new Promise((done) => file.addEventListener("load", done));
  file.readAsArrayBuffer(wavOf([new Float32Array([0, 2]), new Float32Array([-2])]));
  await read;
  const view = new DataView(file.result as ArrayBuffer);
  expect([view.byteLength, view.getUint32(24, true), view.getUint32(40, true)]).toEqual([50, 16_000, 6]);
  expect([44, 46, 48].map((at) => view.getInt16(at, true))).toEqual([0, 32767, -32767]);
  expect([loudness(new Float32Array(0)), loudness(new Float32Array(9).fill(1))]).toEqual([0, 1]);
});
