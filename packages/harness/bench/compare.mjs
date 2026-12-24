/** Paired comparison: exact McNemar, and an interval that resamples families, not rows. */
export function summary(rows, rounds = 10_000) {
  const gains = rows.filter((r) => !r.raw.mark.ok && r.harness.mark.ok).length;
  const losses = rows.filter((r) => r.raw.mark.ok && !r.harness.mark.ok).length;
  const families = new Map();
  for (const r of rows) families.set(r.family, [...(families.get(r.family) ?? []), Number(r.harness.mark.ok) - Number(r.raw.mark.ok)]);
  const groups = [...families.values()];
  let seed = 7;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const means = Array.from({ length: rounds }, () => {
    let sum = 0, n = 0;
    for (let i = 0; i < groups.length; i += 1) for (const d of groups[Math.floor(random() * groups.length)]) (sum += d), (n += 1);
    return sum / n;
  }).sort((a, b) => a - b);
  const middle = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? null;
  const arm = (name) => {
    const all = rows.map((r) => r[name]);
    const fails = {};
    for (const a of all) for (const [key, value] of Object.entries(a.mark)) if (value === "fail") fails[key] = (fails[key] ?? 0) + 1;
    return { noFailureFound: all.filter((a) => a.mark.ok).length, fails, leadIns: all.filter((a) => a.mark.lead).length, medianWords: middle(all.map((a) => a.mark.words)), medianMs: middle(all.map((a) => a.ms)), outputTokens: all.reduce((n, a) => n + a.output, 0), calls: all.reduce((n, a) => n + a.calls, 0) };
  };
  return {
    n: rows.length, raw: arm("raw"), harness: arm("harness"), gains, losses,
    difference: (gains - losses) / rows.length, interval95: [means[Math.floor(rounds * 0.025)], means[Math.floor(rounds * 0.975)]],
    mcnemar: exact(gains, losses),
  };
}

function exact(a, b) {
  const n = a + b;
  let term = 0.5 ** n, sum = 0;
  for (let k = 0; k <= Math.min(a, b); k += 1) {
    sum += term;
    term = (term * (n - k)) / (k + 1);
  }
  return Math.min(1, 2 * sum);
}
