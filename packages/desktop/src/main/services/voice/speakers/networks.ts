import fs from "node:fs";
import { unzipSync } from "fflate";
import { env, InferenceSession, Tensor } from "onnxruntime-web";
import type { Scales } from "./grouping.js";
import type { Network, Networks } from "./listen.js";
import { trunkOf } from "./trunk.js";

/** The four files, by role. */
export type VoiceFiles = Record<"segmentation" | "embedding" | "plda" | "transform", string>;

const HEAD = 10;

/** The tables of a file of NumPy, whose numbers all have 4 or 8 bytes. */
function tables(file: string): Record<string, Float32Array | Float64Array> {
  return Object.fromEntries(
    Object.entries(unzipSync(fs.readFileSync(file))).map(([name, bytes]) => {
      const start = HEAD + bytes[HEAD - 2]! + 256 * bytes[HEAD - 1]!;
      const { buffer } = bytes.slice(start);
      const isWide = Buffer.from(bytes.subarray(HEAD, start)).includes("'<f8'");
      return [name.replace(".npy", ""), isWide ? new Float64Array(buffer) : new Float32Array(buffer)];
    }),
  );
}

async function network(model: Uint8Array, input: string, output: string): Promise<Network> {
  const session = await InferenceSession.create(model, { executionProviders: ["wasm"], logSeverityLevel: 3 });
  return async (numbers, sides) => (await session.run({ [input]: new Tensor("float32", numbers, sides) }))[output]!.data as Float32Array;
}

export async function openNetworks(files: VoiceFiles, threads: number): Promise<Networks> {
  env.wasm.numThreads = threads;
  const { model, input, output, into, bias } = trunkOf(fs.readFileSync(files.embedding));
  return {
    segments: await network(fs.readFileSync(files.segmentation), "waveform", "scores"),
    trunk: await network(model, input, output),
    last: { into, bias },
    scales: { ...tables(files.plda), ...tables(files.transform) } as unknown as Scales,
  };
}
