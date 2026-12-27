import assert from "node:assert/strict";

/** The processor time that work takes, in ms. What the machine does for other programs does not count. */
async function spent(work) {
  const from = process.cpuUsage();
  await work();
  const { user, system } = process.cpuUsage(from);
  return (user + system) / 1000;
}

/** The least of a few runs, up to the first one under the limit: a slow rule is slow each time, a busy machine is not. */
export async function least(work, limit, runs = 4) {
  let best = Infinity;
  for (let i = 0; i < runs && best >= limit; i += 1) best = Math.min(best, await spent(work));
  return best;
}

export async function takesLess(limit, work, what = "it") {
  const took = await least(work, limit);
  assert.ok(took < limit, `${what}: ${Math.round(took)} ms of processor time, for ${limit} at most`);
}
