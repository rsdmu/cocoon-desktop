/** Conversions with exact factors. A unit with two meanings in Canada (gallon, ton) must be named in full. */
import { CalcError, add, div, fromDecimal, make, mul, sub } from "./number.mjs";

const POUND = "0.45359237";
const FOOT = "0.3048";
const times = (a, b) => mul(fromDecimal(a), fromDecimal(b));

/** kind → unit → [factor to the base unit, other names…] */
const KINDS = {
  length: {
    mm: ["0.001", "millimetre", "millimeter", "millimètre"],
    cm: ["0.01", "centimetre", "centimeter", "centimètre"],
    m: ["1", "metre", "meter", "mètre"],
    km: ["1000", "kilometre", "kilometer", "kilomètre"],
    in: ["0.0254", "inch", "inches", "pouce", "po"],
    ft: [FOOT, "foot", "feet", "pied", "pi"],
    yd: ["0.9144", "yard", "verge"],
    mi: ["1609.344", "mile", "mille"],
    nmi: ["1852", "nautical mile", "mille marin"],
  },
  mass: {
    mg: ["0.000001", "milligram", "milligramme"],
    g: ["0.001", "gram", "gramme"],
    kg: ["1", "kilogram", "kilogramme", "kilo"],
    t: ["1000", "tonne", "metric ton", "tonne métrique"],
    oz: [make(45359237n, 1600000000n), "ounce", "once"],
    lb: [POUND, "lbs", "pound", "livre"],
    short_ton: [times(POUND, "2000"), "short ton", "us ton", "tonne courte"],
    long_ton: [times(POUND, "2240"), "long ton", "tonne longue"],
  },
  area: {
    cm2: ["0.0001", "square centimetre", "square centimeter", "centimètre carré"],
    m2: ["1", "square metre", "square meter", "mètre carré"],
    ha: ["10000", "hectare"],
    km2: ["1000000", "square kilometre", "square kilometer", "kilomètre carré"],
    in2: [times("0.0254", "0.0254"), "sq in", "square inch", "square inches", "pouce carré", "po2"],
    ft2: [times(FOOT, FOOT), "sq ft", "sqft", "square foot", "square feet", "pied carré", "pi2"],
    acre: ["4046.8564224", "ac"],
    mi2: [times("1609.344", "1609.344"), "sq mi", "square mile", "mille carré"],
  },
  volume: {
    ml: ["0.001", "millilitre", "milliliter"],
    l: ["1", "litre", "liter"],
    m3: ["1000", "cubic metre", "cubic meter", "mètre cube"],
    ft3: ["28.316846592", "cubic foot", "cubic feet", "pied cube", "pi3"],
    yd3: ["764.554857984", "cubic yard", "verge cube"],
    imp_gal: ["4.54609", "imperial gallon", "canadian gallon", "gallon impérial"],
    us_gal: ["3.785411784", "us gallon", "american gallon", "gallon américain"],
    imp_fl_oz: ["0.0284130625", "imperial fluid ounce", "once liquide impériale"],
    us_fl_oz: ["0.0295735295625", "us fluid ounce", "once liquide américaine"],
    cup: ["0.25", "metric cup", "tasse"],
    tbsp: ["0.015", "tablespoon", "cuillère à soupe", "cuillère à table"],
    tsp: ["0.005", "teaspoon", "cuillère à thé"],
  },
  speed: {
    "m/s": [make(18n, 5n), "metres per second", "mètres par seconde"],
    "km/h": ["1", "kmh", "kph", "kilometres per hour", "kilomètres à l'heure", "kilomètres par heure"],
    mph: ["1.609344", "mi/h", "miles per hour", "milles à l'heure"],
    kn: ["1.852", "knot", "noeud", "nœud"],
  },
  time: {
    s: ["1", "sec", "second", "seconde"],
    min: ["60", "minute"],
    h: ["3600", "hour", "heure", "hr"],
    day: ["86400", "d", "jour"],
    week: ["604800", "semaine"],
  },
  data: {
    b: ["1", "byte", "octet"],
    kb: ["1000", "ko", "kilobyte", "kilooctet"],
    mb: ["1000000", "mo", "megabyte", "mégaoctet"],
    gb: ["1000000000", "go", "gigabyte", "gigaoctet"],
    tb: ["1000000000000", "to", "terabyte", "téraoctet"],
  },
  energy: {
    j: ["1", "joule"],
    kj: ["1000", "kilojoule"],
    kcal: ["4184", "kilocalorie"],
    kwh: ["3600000", "kilowatt-hour", "kilowatt hour", "kilowattheure"],
    btu: ["1055.05585262"],
  },
  pressure: {
    pa: ["1", "pascal"],
    kpa: ["1000", "kilopascal"],
    bar: ["100000"],
    psi: [div(mul(fromDecimal(POUND), fromDecimal("9.80665")), times("0.0254", "0.0254"))],
  },
};

const TEMPERATURES = { c: ["celsius", "°c"], f: ["fahrenheit", "°f"], k: ["kelvin"] };
const DISPLAY = { c: "°C", f: "°F", k: "K", l: "L", ml: "mL", b: "B", kb: "kB", mb: "MB", gb: "GB", tb: "TB", j: "J", kj: "kJ", kwh: "kWh", btu: "BTU", pa: "Pa", kpa: "kPa", m2: "m²", cm2: "cm²", km2: "km²", in2: "in²", ft2: "ft²", mi2: "mi²", m3: "m³", ft3: "ft³", yd3: "yd³" };
const DISPLAY_FR = { in: "po", ft: "pi", yd: "vg", in2: "po²", ft2: "pi²", ft3: "pi³", yd3: "vg³", day: "jours", week: "semaines", b: "o", kb: "ko", mb: "Mo", gb: "Go", tb: "To", mi2: "mi²", imp_gal: "gal imp.", us_gal: "gal US", imp_fl_oz: "oz liq. imp.", us_fl_oz: "oz liq. US", cup: "tasses", tbsp: "c. à soupe", tsp: "c. à thé", short_ton: "tonnes courtes", long_ton: "tonnes longues", kn: "nœuds", mph: "mi/h" };
const DISPLAY_EN = { day: "days", week: "weeks", cup: "cups", imp_gal: "imp gal", us_gal: "US gal", imp_fl_oz: "imp fl oz", us_fl_oz: "US fl oz", short_ton: "short tons", long_ton: "long tons" };
const TWO_MEANINGS = {
  gal: ["imp_gal", "us_gal"], gallon: ["imp_gal", "us_gal"],
  "fl oz": ["imp_fl_oz", "us_fl_oz"], "fluid ounce": ["imp_fl_oz", "us_fl_oz"], "once liquide": ["imp_fl_oz", "us_fl_oz"],
  ton: ["t", "short_ton"],
};

const tidy = (name) => name.trim().toLowerCase().replace(/²/g, "2").replace(/³/g, "3").replace(/[’]/g, "'").replace(/\s+/g, " ");

const index = new Map();
const put = (name, entry) => index.set(tidy(name), entry);
for (const [kind, units] of Object.entries(KINDS))
  for (const [id, [factor, ...names]] of Object.entries(units)) {
    const entry = { kind, id, factor: typeof factor === "string" ? fromDecimal(factor) : factor };
    for (const name of [id, id.replace(/_/g, " "), ...names]) put(name, entry);
  }
for (const [id, names] of Object.entries(TEMPERATURES)) for (const name of [id, ...names]) put(name, { kind: "temperature", id });

/** "mètres carrés" → "mètre carré": each word may carry its plural. */
const singular = (name) => name.split(" ").map((word) => (word.length > 3 ? word.replace(/s$/, "") : word)).join(" ");

function find(name) {
  const key = tidy(name);
  const choices = TWO_MEANINGS[key] ?? TWO_MEANINGS[singular(key)];
  if (choices) throw new CalcError(`"${name}" has two meanings. Use ${choices.join(" or ")}.`, `«\u202f${name}\u202f» a deux sens. Employez ${choices.join(" ou ")}.`);
  const unit = index.get(key) ?? index.get(singular(key));
  if (!unit) throw new CalcError(`The unit "${name}" is not known.`, `L'unité «\u202f${name}\u202f» n'est pas connue.`);
  return unit;
}

const NINE_FIFTHS = make(9n, 5n);
const toCelsius = { c: (v) => v, f: (v) => div(sub(v, fromDecimal("32")), NINE_FIFTHS), k: (v) => sub(v, fromDecimal("273.15")) };
const fromCelsius = { c: (v) => v, f: (v) => add(mul(v, NINE_FIFTHS), fromDecimal("32")), k: (v) => add(v, fromDecimal("273.15")) };

export function unitLabel(id, language) {
  return (language === "fr" ? DISPLAY_FR[id] : DISPLAY_EN[id]) ?? DISPLAY[id] ?? id;
}

export function convert(value, fromName, toName) {
  const from = find(fromName);
  const to = find(toName);
  if (from.kind !== to.kind) throw new CalcError(`"${fromName}" and "${toName}" do not measure the same thing.`, `«\u202f${fromName}\u202f» et «\u202f${toName}\u202f» ne mesurent pas la même chose.`);
  if (from.kind === "temperature") {
    const celsius = toCelsius[from.id](value);
    if (add(celsius, fromDecimal("273.15")).n < 0n) throw new CalcError("This temperature is below absolute zero.", "Cette température est sous le zéro absolu.");
    return { value: fromCelsius[to.id](celsius), from: from.id, to: to.id };
  }
  return { value: div(mul(value, from.factor), to.factor), from: from.id, to: to.id };
}
