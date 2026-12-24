/** The four tools: what they take, and what they answer in English or in French. */
import { calculate, functionNames } from "./expression.mjs";
import { CalcError, forPeople, toDecimal } from "./number.mjs";
import { convert, unitLabel } from "./units.mjs";
import { MAX_BUSINESS_DAYS, addBusinessDays, daysBetween, iso, parseDate } from "./dates.mjs";

const LANGUAGE = { type: "string", enum: ["en", "fr"], description: "Language of the answer, and how commas in numbers are read. Default: en." };
const EASTER = { type: "string", enum: ["good_friday", "easter_monday", "both"], description: "Which Easter day is a holiday. Default: good_friday." };
const EXTRA = { type: "array", items: { type: "string" }, maxItems: 200, description: "Other days off, as YYYY-MM-DD." };
const day = (description) => ({ type: "string", description: `${description}, as YYYY-MM-DD.` });
const object = (properties, required) => ({ type: "object", properties, required, additionalProperties: false });
const HINTS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const show = (value, language) => {
  const { text, cut } = toDecimal(value);
  return { value: text, exact: value.exact && !cut, text: `${value.exact && !cut ? "" : "≈ "}${forPeople(text, language)}` };
};

const longDate = (time, language) => new Intl.DateTimeFormat(language === "fr" ? "fr-CA" : "en-CA", { dateStyle: "full", timeZone: "UTC" }).format(time);

const calendarOptions = (args) => ({ easter: args.easter ?? "good_friday", extra: (args.extra_holidays ?? []).map(parseDate) });

function skipped(holidays, language) {
  if (!holidays.length) return "";
  // A long period would drown the answer: the count is enough.
  if (holidays.length > 12) return language === "fr" ? ` Jours fériés exclus\u00a0: ${holidays.length}.` : ` Holidays left out: ${holidays.length}.`;
  const names = holidays.map((h) => `${h[language]} (${h.date})`).join(", ");
  return language === "fr" ? ` Jours fériés exclus\u00a0: ${names}.` : ` Holidays left out: ${names}.`;
}

const publicHolidays = (holidays, language) => holidays.map((h) => ({ date: h.date, name: h[language] }));

export const tools = [
  {
    name: "calculate",
    title: "Calculate",
    description: `Calculates an expression exactly. Operators: + - * / ^ ( ) %. Functions: ${functionNames.join(", ")}; put ; between their values. 200 + 15% gives 230.`,
    inputSchema: object({ expression: { type: "string", minLength: 1, maxLength: 1000, description: "Example: (1250.50 + 340) * 1.14975" }, language: LANGUAGE }, ["expression"]),
    annotations: { title: "Calculate", ...HINTS },
    run(args, language) {
      const result = show(calculate(args.expression, args.language), language);
      return { text: result.text, data: { value: result.value, exact: result.exact } };
    },
  },
  {
    name: "convert_units",
    title: "Convert units",
    description: "Converts a value between units of length, mass, area, volume, temperature, speed, time, data, energy or pressure. Examples: km, mi, ft2, ha, lb, C, F, imp_gal, us_gal.",
    inputSchema: object({ value: { type: "number", description: "The value to convert." }, from: { type: "string", minLength: 1, maxLength: 60, description: "Its unit." }, to: { type: "string", minLength: 1, maxLength: 60, description: "The unit wanted." }, language: LANGUAGE }, ["value", "from", "to"]),
    annotations: { title: "Convert units", ...HINTS },
    run(args, language) {
      const source = decimalOf(args.value);
      const { value, from, to } = convert(source, args.from, args.to);
      const result = show(value, language);
      return {
        text: `${show(source, language).text}\u00a0${unitLabel(from, language)} ${result.exact ? "=" : "≈"} ${result.text.replace("≈ ", "")}\u00a0${unitLabel(to, language)}`,
        data: { value: result.value, exact: result.exact, from, to },
      };
    },
  },
  {
    name: "days_between",
    title: "Days between two dates",
    description: "Counts the calendar days and the business days (Québec holidays left out) from one date to another. The first day is not counted, the last one is.",
    inputSchema: object({ start: day("First date"), end: day("Last date"), easter: EASTER, extra_holidays: EXTRA, language: LANGUAGE }, ["start", "end"]),
    annotations: { title: "Days between two dates", ...HINTS },
    run(args, language) {
      const start = parseDate(args.start);
      const end = parseDate(args.end);
      const { days, businessDays, holidays } = daysBetween(start, end, calendarOptions(args));
      const n = (value) => forPeople(String(value), language);
      const text = language === "fr"
        ? `Du ${iso(start)} au ${iso(end)}\u00a0: ${n(days)} jour${Math.abs(days) > 1 ? "s" : ""} civil${Math.abs(days) > 1 ? "s" : ""}, ${n(businessDays)} jour${Math.abs(businessDays) > 1 ? "s" : ""} ouvrable${Math.abs(businessDays) > 1 ? "s" : ""}.`
        : `From ${iso(start)} to ${iso(end)}: ${n(days)} calendar day${Math.abs(days) === 1 ? "" : "s"}, ${n(businessDays)} business day${Math.abs(businessDays) === 1 ? "" : "s"}.`;
      return { text: text + skipped(holidays, language), data: { days, businessDays, holidays: publicHolidays(holidays, language) } };
    },
  },
  {
    name: "add_business_days",
    title: "Add business days",
    description: "Finds the date a number of business days after (or before, if negative) a date. Weekends and Québec holidays are left out. The first day is not counted.",
    inputSchema: object({ date: day("Starting date"), days: { type: "integer", minimum: -MAX_BUSINESS_DAYS, maximum: MAX_BUSINESS_DAYS, description: "Number of business days." }, easter: EASTER, extra_holidays: EXTRA, language: LANGUAGE }, ["date", "days"]),
    annotations: { title: "Add business days", ...HINTS },
    run(args, language) {
      const { time, date, holidays } = addBusinessDays(parseDate(args.date), args.days, calendarOptions(args));
      return { text: `${longDate(time, language)} (${date}).${skipped(holidays, language)}`, data: { date, holidays: publicHolidays(holidays, language) } };
    },
  },
];

/** A JSON number as the exact decimal the person wrote: 0.1 stays 0.1. */
function decimalOf(value) {
  const [mantissa, exponent = "0"] = String(Math.abs(value)).split("e");
  const digits = calculate(`${mantissa} * 10^(${exponent.replace("+", "")})`);
  return value < 0 ? { ...digits, n: -digits.n } : digits;
}

function check(schema, args) {
  const wrong = (name, en, fr) => new CalcError(`"${name}" ${en}.`, `«\u202f${name}\u202f» ${fr}.`);
  for (const name of schema.required) if (args[name] === undefined) throw wrong(name, "is missing", "est manquant");
  for (const [name, value] of Object.entries(args)) {
    const rule = Object.hasOwn(schema.properties, name) ? schema.properties[name] : undefined;
    if (!rule) throw wrong(name, "is not expected", "n'est pas attendu");
    if (rule.enum && !rule.enum.includes(value)) throw wrong(name, `must be one of: ${rule.enum.join(", ")}`, `doit être l'un de ceux-ci\u00a0: ${rule.enum.join(", ")}`);
    if (rule.type === "string" && typeof value !== "string") throw wrong(name, "must be text", "doit être du texte");
    if (rule.maxLength && value.length > rule.maxLength) throw wrong(name, "is too long", "est trop long");
    if (rule.type === "number" && !Number.isFinite(value)) throw wrong(name, "must be a number", "doit être un nombre");
    if (rule.type === "integer" && (!Number.isInteger(value) || value < rule.minimum || value > rule.maximum)) throw wrong(name, `must be a whole number from ${rule.minimum} to ${rule.maximum}`, `doit être un nombre entier de ${rule.minimum} à ${rule.maximum}`);
    if (rule.type === "array" && (!Array.isArray(value) || value.length > rule.maxItems || value.some((item) => typeof item !== "string"))) throw wrong(name, "must be a list of dates", "doit être une liste de dates");
  }
}

/** An error of the person or the model comes back as a readable result, so it can be corrected. */
export function callTool(tool, args) {
  const language = args.language === "fr" ? "fr" : "en";
  try {
    check(tool.inputSchema, args);
    const { text, data } = tool.run(args, language);
    return { content: [{ type: "text", text }], structuredContent: data, isError: false };
  } catch (error) {
    if (!(error instanceof CalcError)) throw error;
    return { content: [{ type: "text", text: error[language] }], isError: true };
  }
}
