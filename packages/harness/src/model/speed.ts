/** How fast this computer really is, from the server's own clock. */
export interface Speed { note(sample: { promptTokens: number; promptMs: number; outputTokens: number; outputMs: number }): void; estimateMs(promptTokens: number, outputTokens: number): number }

const WEIGHT = 0.3;

export function createSpeed(): Speed {
  // A slow laptop, until something was measured.
  let prompt = 150;
  let output = 12;
  let measured = { prompt: false, output: false };
  const moved = (old: number, now: number, known: boolean): number => (known ? old + WEIGHT * (now - old) : now);
  return {
    note({ promptTokens, promptMs, outputTokens, outputMs }) {
      // A handful of tokens says more about the overhead than about the speed.
      if (promptTokens >= 64 && promptMs > 0) {
        prompt = moved(prompt, (promptTokens * 1000) / promptMs, measured.prompt);
        measured = { ...measured, prompt: true };
      }
      if (outputTokens >= 8 && outputMs > 0) {
        output = moved(output, (outputTokens * 1000) / outputMs, measured.output);
        measured = { ...measured, output: true };
      }
    },
    estimateMs: (promptTokens, outputTokens) => Math.round((promptTokens / prompt + outputTokens / output) * 1000),
  };
}
