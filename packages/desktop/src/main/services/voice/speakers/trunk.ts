/**
 * The network of the voices weighs one window of ten seconds at a time, and works over most of the sound again for the next.
 * Cut before its last step, it reads the sound once from one end to the other, ten times faster, and the last step is done
 * here for each voice of each window. A file of ONNX is a list of numbered fields, each of which can be copied as it is.
 */
const LAST_KEPT = "/layer4/layer4.2/Relu_1_output_0";
const SOUND_IN = "feats";
const INTO = "onnx::MatMul_577";
const BIAS = "resnet.seg_1.bias";

const MODEL = { graph: 7 };
const GRAPH = { node: 1, weights: 5, input: 11, output: 12 };
const NODE = { output: 2 };
const TENSOR = { name: 8, raw: 9 };
const VALUE = { name: 1, type: 2 };

interface Field {
  number: number;
  /** The bytes of the field, its number and its length included. */
  whole: Uint8Array;
  /** What is in it; empty for a plain number. */
  inside: Uint8Array;
}

const words = new TextDecoder();

function* fieldsOf(bytes: Uint8Array): Generator<Field> {
  let at = 0;
  const number = (): number => {
    let value = 0;
    for (let by = 1; ; by *= 128) {
      const byte = bytes[at++];
      if (byte === undefined) throw new Error("This file of the voices is cut.");
      value += (byte & 127) * by;
      if (byte < 128) return value;
    }
  };
  while (at < bytes.length) {
    const start = at;
    const key = number();
    const kind = key & 7;
    const length = kind === 2 ? number() : 0;
    const inside = at;
    if (kind === 0) number();
    else at += kind === 1 ? 8 : kind === 5 ? 4 : length;
    yield { number: key >>> 3, whole: bytes.subarray(start, at), inside: kind === 2 ? bytes.subarray(inside, at) : new Uint8Array() };
  }
}

const inside = (bytes: Uint8Array, number: number): Uint8Array | undefined => [...fieldsOf(bytes)].find((field) => field.number === number)?.inside;
const nameIn = (bytes: Uint8Array, number: number): string => words.decode(inside(bytes, number));

function varint(value: number): number[] {
  const out: number[] = [];
  for (; value > 127; value = Math.floor(value / 128)) out.push((value % 128) + 128);
  return [...out, value];
}
const field = (number: number, content: Uint8Array | string): Buffer => {
  const bytes = Buffer.from(content as string);
  return Buffer.concat([Uint8Array.from([...varint(number * 8 + 2), ...varint(bytes.length)]), bytes]);
};
/** Numbers of 32 bits, as many as one gives along each side; a side without a number is free. */
const value = (name: string, sides?: string[]): Buffer => {
  const shape = sides?.map((side) => field(1, field(2, side))) ?? [];
  const numbers = Buffer.concat([Uint8Array.from([1 * 8, 1]), ...(sides ? [field(2, Buffer.concat(shape))] : [])]);
  return Buffer.concat([field(VALUE.name, name), field(VALUE.type, field(1, numbers))]);
};
const floats = (tensor: Uint8Array): Float32Array => new Float32Array(Uint8Array.from(inside(tensor, TENSOR.raw) ?? []).buffer);

export interface Trunk {
  model: Uint8Array;
  input: string;
  output: string;
  /** The last step: what goes in × `SIZE`, then what is added. */
  into: Float32Array;
  bias: Float32Array;
}

export function trunkOf(file: Uint8Array): Trunk {
  const last: Record<string, Float32Array> = {};
  let done = false;
  const graph = (bytes: Uint8Array): Buffer => {
    const kept: Uint8Array[] = [];
    for (const { number, whole, inside: part } of fieldsOf(bytes)) {
      if (number === GRAPH.node) {
        if (!done) kept.push(whole);
        done ||= nameIn(part, NODE.output) === LAST_KEPT;
      } else if (number === GRAPH.weights) {
        const name = nameIn(part, TENSOR.name);
        if (name === INTO || name === BIAS) last[name] = floats(part);
        else kept.push(whole);
      } else if (number !== GRAPH.input && number !== GRAPH.output) kept.push(whole);
    }
    return Buffer.concat([...kept, field(GRAPH.input, value(SOUND_IN, ["one", "frames", "bands"])), field(GRAPH.output, value(LAST_KEPT))]);
  };
  const model = Buffer.concat([...fieldsOf(file)].map(({ number, whole, inside: part }) => (number === MODEL.graph ? field(MODEL.graph, graph(part)) : whole)));
  const [into, bias] = [last[INTO], last[BIAS]];
  if (!done || !into || !bias) throw new Error("This file of the voices is not the one that was chosen.");
  return { model, input: SOUND_IN, output: LAST_KEPT, into, bias };
}
