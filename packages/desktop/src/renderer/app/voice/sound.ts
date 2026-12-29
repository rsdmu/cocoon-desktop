import { SOUND } from "@cocoon/shared";
import tap from "./tap.worklet.js?url&no-inline";

/** A WAV of one channel, 16 bits: what the gateway takes. */
export function wavOf(chunks: readonly Float32Array[]): Blob {
  const count = chunks.reduce((sum, one) => sum + one.length, 0);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const word = (at: number, text: string) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, 36 + count * 2, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SOUND.rate, true);
  view.setUint32(28, SOUND.rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, count * 2, true);
  let at = 44;
  for (const chunk of chunks) {
    for (const one of chunk) {
      view.setInt16(at, Math.max(-1, Math.min(1, one)) * 0x7fff, true);
      at += 2;
    }
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}

/** How loud it is, from 0 to 1: a voice at a normal distance fills about two thirds. */
export function loudness(chunk: Float32Array): number {
  const mean = chunk.reduce((sum, one) => sum + one * one, 0) / (chunk.length || 1);
  return Math.min(1, Math.sqrt(mean) * 6);
}

interface Hearing {
  /** Many voices, some of them out of a loudspeaker: nothing is taken for an echo. */
  room?: boolean;
  /** Seconds in one part. */
  part: number;
  onPart: (wav: Blob, last: boolean) => void;
  onLevel: (level: number) => void;
  /** The microphone was taken away. */
  onLost: () => void;
}

/** What the thread of the sound still holds comes at once; should it not, one does not wait for it. */
const FLUSH_MS = 300;

/** Opens the microphone, which the system may ask about. `stop` closes it at once, then gives the last part. */
export async function openMicrophone({ room = false, part, onPart, onLevel, onLost }: Hearing): Promise<{ stop: () => void }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, autoGainControl: true, echoCancellation: !room } });
  const tracks = stream.getTracks();
  const context = new AudioContext({ sampleRate: SOUND.rate });
  let held: Float32Array[] = [];
  let count = 0;
  let open = true;
  let over = false;
  let node: AudioWorkletNode;
  const close = () => {
    open = false;
    for (const track of tracks) track.stop();
  };
  const finish = () => {
    if (over) return;
    over = true;
    void context.close();
    onPart(wavOf(held), true);
  };
  try {
    await context.audioWorklet.addModule(tap);
    node = new AudioWorkletNode(context, "tap", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
    node.port.onmessage = ({ data }: MessageEvent<Float32Array | null>) => {
      if (over) return;
      if (!data) return finish();
      held.push(data);
      if (!open) return;
      onLevel(loudness(data));
      count += data.length;
      if (count < part * SOUND.rate) return;
      onPart(wavOf(held), false);
      held = [];
      count = 0;
    };
    context.createMediaStreamSource(stream).connect(node);
  } catch (error) {
    close();
    void context.close();
    throw error;
  }
  for (const track of tracks) track.addEventListener("ended", onLost);
  return {
    stop: () => {
      if (!open) return;
      close();
      node.port.postMessage(null);
      setTimeout(finish, FLUSH_MS);
    },
  };
}
