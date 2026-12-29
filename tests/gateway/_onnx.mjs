// Two small networks with the shapes of the real ones, written here byte by byte: no model is in the repository.
import { zipSync } from "fflate";

const varint = (value) => {
  const out = [];
  for (; value > 127; value = Math.floor(value / 128)) out.push((value % 128) + 128);
  return [...out, value];
};
const plain = (number, value) => Buffer.from([...varint(number * 8), ...varint(value)]);
const part = (number, content) => {
  const bytes = Buffer.from(content);
  return Buffer.concat([Buffer.from([...varint(number * 8 + 2), ...varint(bytes.length)]), bytes]);
};
const FLOAT = 1;
const INT64 = 7;
const bytesOf = (numbers) => Buffer.from(numbers.buffer, numbers.byteOffset, numbers.byteLength);
const tensor = (name, sides, numbers) =>
  Buffer.concat([...sides.map((side) => plain(1, side)), plain(2, numbers instanceof BigInt64Array ? INT64 : FLOAT), part(8, name), part(9, bytesOf(numbers))]);
const node = (op, inputs, output, sizes = {}) =>
  Buffer.concat([
    ...inputs.map((name) => part(1, name)), part(2, output), part(4, op),
    ...Object.entries(sizes).map(([name, values]) => part(5, Buffer.concat([part(1, name), ...values.map((value) => plain(8, value)), plain(20, 7)]))),
  ]);
const port = (name, sides) => {
  const shape = Buffer.concat(sides.map((side) => part(1, part(2, side))));
  return Buffer.concat([part(1, name), part(2, part(1, Buffer.concat([plain(1, FLOAT), part(2, shape)])))]);
};
const model = ({ nodes, weights, inputs, output }) =>
  Buffer.concat([
    plain(1, 8),
    part(7, Buffer.concat([...nodes.map((one) => part(1, one)), part(2, "small"), ...weights.map((one) => part(5, one)), ...inputs.map((one) => part(11, one)), part(12, output)])),
    part(8, Buffer.concat([part(1, ""), plain(2, 13)])),
  ]);

/** Hears one voice where the sound is loud: 589 answers for ten seconds, of seven numbers. */
export const segmentation = () =>
  model({
    nodes: [
      node("Abs", ["waveform"], "loud"),
      node("AveragePool", ["loud"], "level", { kernel_shape: [991], strides: [270] }),
      node("Transpose", ["level"], "turned", { perm: [0, 2, 1] }),
      node("MatMul", ["turned", "by"], "more"),
      node("Add", ["more", "than"], "scores"),
    ],
    weights: [tensor("by", [1, 7], Float32Array.of(0, 100, 0, 0, 0, 0, 0)), tensor("than", [7], Float32Array.of(1, 0, -9, -9, -9, -9, -9))],
    inputs: [port("waveform", ["n", "one", "samples"])],
    output: port("scores", ["n", "frames", "answers"]),
  });

/** Ten bands of 256 numbers for each 80 ms, then a last step that Cocoon does by itself: here it is one that nothing can run. */
export const embedding = ({ into, bias, last = "/layer4/layer4.2/Relu_1_output_0" }) =>
  model({
    nodes: [
      node("Unsqueeze", ["feats", "axis"], "one"),
      node("AveragePool", ["one"], "bands", { kernel_shape: [8, 8], strides: [8, 8] }),
      node("Transpose", ["bands"], "turned", { perm: [0, 1, 3, 2] }),
      node("Mul", ["turned", "wide"], last),
      node("NobodyKnowsThis", [last, "weights", "onnx::MatMul_577", "resnet.seg_1.bias"], "embs"),
    ],
    weights: [
      tensor("axis", [1], BigInt64Array.of(1n)), tensor("wide", [1, 256, 1, 1], Float32Array.from({ length: 256 }, (_, i) => Math.sin(i))),
      tensor("onnx::MatMul_577", [5120, 256], into), tensor("resnet.seg_1.bias", [256], bias),
    ],
    inputs: [port("feats", ["n", "frames", "bands"]), port("weights", ["n", "voices", "answers"])],
    output: port("embs", ["n", "voices", "size"]),
  });

/** A file of NumPy with these tables. */
export const npz = (tables) =>
  zipSync(Object.fromEntries(Object.entries(tables).map(([name, numbers]) => {
    const kind = numbers instanceof Float64Array ? "<f8" : "<f4";
    const about = `{'descr': '${kind}', 'fortran_order': False, 'shape': (${numbers.length},), }`.padEnd(117) + "\n";
    return [`${name}.npy`, Buffer.concat([Buffer.from([0x93, ...Buffer.from("NUMPY"), 1, 0, about.length, 0]), Buffer.from(about), bytesOf(numbers)])];
  })));
