// A language model of 117 kilobytes and a training for it, both made of chance: they mean nothing, and the real engine
// runs them in a moment. What the training is for can be tried so, with no model on the computer.
import fs from "node:fs";

/** The same numbers each time. */
function chance(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 31 - 1;
  };
}

const KIND = { u32: 4, f32: 6, bool: 7, text: 8, list: 9, i32: 5 };
class Bytes {
  parts = [];
  u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n); this.parts.push(b); return this; }
  u64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); this.parts.push(b); return this; }
  text(s) { const b = Buffer.from(s); this.u64(b.length); this.parts.push(b); return this; }
  numbers(kind, list) { this.parts.push(Buffer.from(kind === "f32" ? Float32Array.from(list).buffer : Int32Array.from(list).buffer)); return this; }
  value(kind, value) {
    if (kind === "text") return this.text(value);
    if (kind === "bool") { this.parts.push(Buffer.from([value ? 1 : 0])); return this; }
    return kind === "u32" ? this.u32(value) : this.numbers(kind, [value]);
  }
  whole() { return Buffer.concat(this.parts); }
}

const ALIGN = 32;
const padded = (n) => Math.ceil(n / ALIGN) * ALIGN;

/** `facts`: [name, kind, value], or [name, "list", kind, values]. `tensors`: [name, shape as the engine counts it, numbers]. */
function gguf(facts, tensors) {
  const head = new Bytes();
  head.parts.push(Buffer.from("GGUF"));
  head.u32(3).u64(tensors.length).u64(facts.length);
  for (const [name, kind, value, values] of facts) {
    head.text(name).u32(KIND[kind]);
    if (kind !== "list") { head.value(kind, value); continue; }
    head.u32(KIND[value]).u64(values.length);
    if (value === "text") for (const one of values) head.text(one);
    else head.numbers(value, values);
  }
  let at = 0;
  for (const [name, shape, numbers] of tensors) {
    head.text(name).u32(shape.length);
    for (const n of shape) head.u64(n);
    head.u32(0).u64(at);
    at += padded(numbers.length * 4);
  }
  const start = head.whole();
  const body = tensors.flatMap(([, , numbers]) => [Buffer.from(Float32Array.from(numbers).buffer), Buffer.alloc(padded(numbers.length * 4) - numbers.length * 4)]);
  return Buffer.concat([start, Buffer.alloc(padded(start.length) - start.length), ...body]);
}

const WIDTH = 32, INNER = 64, RANK = 4;
/** Each byte is a word, and these are the marks that Cocoon opens an answer with. */
const MARKS = ["<|message_user|>", "<|message_system|>", "<|message_assistant|>", "<|message_model|>", "<|content_text|>", "<|end|>"];
const WORDS = ["<unk>", "<s>", "</s>", ...Array.from({ length: 256 }, (_, i) => `<0x${i.toString(16).toUpperCase().padStart(2, "0")}>`), ...MARKS];
const KINDS = WORDS.map((word, i) => (i === 0 ? 2 : i < 3 || MARKS.includes(word) ? 3 : 6));
const TEMPLATE = "{% for one in messages %}<|message_{{ one.role }}|>{{ one.content }}<|end|>{% endfor %}{% if add_generation_prompt %}<|message_assistant|>{% endif %}";

export function writeModel(file, seed = 7) {
  const next = chance(seed);
  const some = (count, size = 1) => Array.from({ length: count }, () => next() * size);
  const table = (name, columns, rows, size) => [name, [columns, rows], some(columns * rows, size)];
  const ones = (name) => [name, [WIDTH], Array(WIDTH).fill(1)];
  fs.writeFileSync(file, gguf([
    ["general.architecture", "text", "llama"], ["general.name", "text", "Chance"], ["general.file_type", "u32", 0],
    ["llama.context_length", "u32", 32_768], ["llama.embedding_length", "u32", WIDTH], ["llama.block_count", "u32", 1], ["llama.feed_forward_length", "u32", INNER],
    ["llama.attention.head_count", "u32", 2], ["llama.attention.head_count_kv", "u32", 2], ["llama.rope.dimension_count", "u32", WIDTH / 2],
    ["llama.attention.layer_norm_rms_epsilon", "f32", 1e-5], ["llama.vocab_size", "u32", WORDS.length],
    ["tokenizer.ggml.model", "text", "llama"], ["tokenizer.ggml.tokens", "list", "text", WORDS], ["tokenizer.ggml.scores", "list", "f32", WORDS.map(() => 0)],
    ["tokenizer.ggml.token_type", "list", "i32", KINDS], ["tokenizer.ggml.unknown_token_id", "u32", 0], ["tokenizer.ggml.bos_token_id", "u32", 1],
    ["tokenizer.ggml.eos_token_id", "u32", 2], ["tokenizer.ggml.add_bos_token", "bool", true], ["tokenizer.chat_template", "text", TEMPLATE],
  ], [
    table("token_embd.weight", WIDTH, WORDS.length), ones("output_norm.weight"), table("output.weight", WIDTH, WORDS.length),
    ones("blk.0.attn_norm.weight"), ...["attn_q", "attn_k", "attn_v", "attn_output"].map((name) => table(`blk.0.${name}.weight`, WIDTH, WIDTH, 0.3)),
    ones("blk.0.ffn_norm.weight"), table("blk.0.ffn_gate.weight", WIDTH, INNER, 0.3), table("blk.0.ffn_down.weight", INNER, WIDTH, 0.3), table("blk.0.ffn_up.weight", WIDTH, INNER, 0.3),
  ]));
}

/** A small file that is laid over the model, as a real training is. It is strong enough to change what the model says. */
export function writeTraining(file, seed = 11) {
  const next = chance(seed);
  const some = (count) => Array.from({ length: count }, next);
  fs.writeFileSync(file, gguf(
    [["general.type", "text", "adapter"], ["general.architecture", "text", "llama"], ["adapter.type", "text", "lora"], ["adapter.lora.alpha", "f32", 4 * RANK]],
    ["attn_output", "attn_v"].flatMap((name) => [
      [`blk.0.${name}.weight.lora_a`, [WIDTH, RANK], some(WIDTH * RANK)],
      [`blk.0.${name}.weight.lora_b`, [RANK, WIDTH], some(RANK * WIDTH)],
    ]),
  ));
}
