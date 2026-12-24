/**
 * Exact numbers: a fraction of two big integers. 0.1 + 0.2 is 0.3, and a sum of money
 * never loses a cent. `exact` turns false after a root, a logarithm or a constant.
 */
export class CalcError extends Error {
  /** @param {string} en @param {string} fr */
  constructor(en, fr) {
    super(en);
    this.en = en;
    this.fr = fr;
  }
}

// Large enough for any office sum, small enough to answer at once.
const MAX_DIGITS = 400;
const LIMIT = 10n ** BigInt(MAX_DIGITS);

const abs = (n) => (n < 0n ? -n : n);
const gcd = (a, b) => {
  while (b) [a, b] = [b, a % b];
  return a;
};

const tooLarge = () => new CalcError("The number is too large.", "Le nombre est trop grand.");

export function make(n, d = 1n, exact = true) {
  if (d === 0n) throw new CalcError("Division by zero.", "Division par zéro.");
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(abs(n), d) || 1n;
  n /= g;
  d /= g;
  if (abs(n) > LIMIT || d > LIMIT) throw tooLarge();
  return { n, d, exact };
}

/** "12.50" → 25/2. Only digits and one point: the caller has read the separators. */
export function fromDecimal(text) {
  const [whole, part = ""] = text.split(".");
  if (whole.length + part.length > MAX_DIGITS) throw tooLarge();
  return make(BigInt(whole + part), 10n ** BigInt(part.length));
}

export function fromFloat(value) {
  if (!Number.isFinite(value)) throw new CalcError("This has no real result.", "Ce calcul n'a pas de résultat réel.");
  // 15 significant digits: beyond them a float is noise.
  const [mantissa, exponent] = value.toExponential(14).split("e");
  const power = Number(exponent);
  const sign = mantissa.startsWith("-") ? -1n : 1n;
  const digits = BigInt(mantissa.replace(/[-.]/g, "")) * sign;
  const shift = power - 14;
  return shift >= 0 ? make(digits * 10n ** BigInt(shift), 1n, false) : make(digits, 10n ** BigInt(-shift), false);
}

/** Divides as text so that very long fractions do not become NaN. */
export function toFloat(a) {
  return Number(toDecimal(a, 30).text);
}

export const add = (a, b) => make(a.n * b.d + b.n * a.d, a.d * b.d, a.exact && b.exact);
export const sub = (a, b) => make(a.n * b.d - b.n * a.d, a.d * b.d, a.exact && b.exact);
export const mul = (a, b) => make(a.n * b.n, a.d * b.d, a.exact && b.exact);
export const div = (a, b) => make(a.n * b.d, a.d * b.n, a.exact && b.exact);
export const neg = (a) => ({ ...a, n: -a.n });
export const compare = (a, b) => {
  const left = a.n * b.d;
  const right = b.n * a.d;
  return left < right ? -1 : left > right ? 1 : 0;
};

export function pow(a, b) {
  if (b.d !== 1n) return fromFloat(toFloat(a) ** toFloat(b));
  const size = abs(b.n);
  // Checked before the work: 9^999999999 would otherwise hold the process.
  const digits = BigInt(Math.max(abs(a.n).toString().length, a.d.toString().length) - 1);
  if (size > 2000n || digits * size > BigInt(MAX_DIGITS)) {
    if (abs(a.n) === a.d) return make(a.n < 0n && size % 2n ? -1n : 1n, 1n, a.exact);
    if (a.n === 0n && b.n > 0n) return a;
    throw tooLarge();
  }
  const n = a.n ** size;
  const d = a.d ** size;
  return b.n < 0n ? make(d, n, a.exact && b.exact) : make(n, d, a.exact && b.exact);
}

/** Rounds half away from zero, as people do with money. */
export function round(a, places = 0) {
  const scale = 10n ** BigInt(Math.abs(places));
  const n = places >= 0 ? a.n * scale : a.n;
  const d = places >= 0 ? a.d : a.d * scale;
  const units = (abs(n) * 2n + d) / (d * 2n) * (n < 0n ? -1n : 1n);
  return places >= 0 ? make(units, scale, a.exact) : make(units * scale, 1n, a.exact);
}

export const floor = (a) => make(a.n >= 0n || a.n % a.d === 0n ? a.n / a.d : a.n / a.d - 1n, 1n, a.exact);

/** Plain decimal text. `cut` says that digits were left out. */
export function toDecimal(a, places = 12) {
  // A small result keeps its first digits: 0.0000000000001 is not 0.
  const lead = a.n === 0n ? 0 : Math.max(0, a.d.toString().length - abs(a.n).toString().length);
  const kept = Math.min(places + (lead > 3 ? lead : 0), MAX_DIGITS);
  const scale = 10n ** BigInt(kept);
  const scaled = abs(a.n) * scale;
  const units = (scaled * 2n + a.d) / (a.d * 2n);
  const digits = units.toString().padStart(kept + 1, "0");
  const whole = digits.slice(0, digits.length - kept);
  const part = kept ? digits.slice(-kept).replace(/0+$/, "") : "";
  const sign = a.n < 0n && units > 0n ? "-" : "";
  return { text: `${sign}${whole}${part ? `.${part}` : ""}`, cut: scaled % a.d !== 0n };
}

/** 1234.5 → "1,234.5" in English, "1 234,5" in French (narrow no-break space). */
export function forPeople(text, language) {
  const [, sign, whole, part] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, language === "fr" ? "\u202f" : ",");
  return `${sign}${grouped}${part ? `${language === "fr" ? "," : "."}${part}` : ""}`;
}
