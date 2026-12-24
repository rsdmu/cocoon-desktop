/**
 * Days and business days. Dates are whole days in UTC, so a change of hour never moves one.
 * Holidays: the general statutory holidays of Québec (Act respecting labour standards and
 * National Holiday Act). An employer gives Good Friday or Easter Monday, so `easter` chooses.
 */
import { CalcError } from "./number.mjs";

const DAY = 86_400_000;
const FIRST_YEAR = 1900;
const LAST_YEAR = 2200;
export const MAX_BUSINESS_DAYS = 5000;

const at = (year, month, day) => Date.UTC(year, month - 1, day);
export const iso = (time) => new Date(time).toISOString().slice(0, 10);
const weekday = (time) => new Date(time).getUTCDay();

export function parseDate(text) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  const time = parts ? at(Number(parts[1]), Number(parts[2]), Number(parts[3])) : Number.NaN;
  // Date.UTC turns February 30 into March 1: compare with what was written.
  if (!parts || iso(time) !== text.trim()) throw new CalcError(`"${text}" is not a date. Write it as 2026-06-24.`, `«\u202f${text}\u202f» n'est pas une date. Écrivez-la ainsi\u00a0: 2026-06-24.`);
  inRange(time);
  return time;
}

function inRange(time) {
  const year = new Date(time).getUTCFullYear();
  if (year < FIRST_YEAR || year > LAST_YEAR) throw new CalcError(`Dates go from ${FIRST_YEAR} to ${LAST_YEAR}.`, `Les dates vont de ${FIRST_YEAR} à ${LAST_YEAR}.`);
}

/** Easter Sunday, Gregorian calendar (Meeus, Jones and Butcher). */
function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return at(year, Math.floor(f / 31), (f % 31) + 1);
}

const monday = (year, month, nth) => {
  const first = at(year, month, 1);
  return first + (((8 - weekday(first)) % 7) + (nth - 1) * 7) * DAY;
};

/** June 24 and July 1 move to the next day when they fall on a Sunday; the others do not move. */
const afterSunday = (time) => (weekday(time) === 0 ? time + DAY : time);

export function quebecHolidays(year, easter = "good_friday") {
  const sunday = easterSunday(year);
  const beforeMay25 = at(year, 5, 24);
  const list = [
    [at(year, 1, 1), "New Year's Day", "Jour de l'An"],
    ...(easter !== "easter_monday" ? [[sunday - 2 * DAY, "Good Friday", "Vendredi saint"]] : []),
    ...(easter !== "good_friday" ? [[sunday + DAY, "Easter Monday", "Lundi de Pâques"]] : []),
    [beforeMay25 - ((weekday(beforeMay25) + 6) % 7) * DAY, "National Patriots' Day", "Journée nationale des patriotes"],
    [afterSunday(at(year, 6, 24)), "Québec's National Holiday", "Fête nationale du Québec"],
    [afterSunday(at(year, 7, 1)), "Canada Day", "Fête du Canada"],
    [monday(year, 9, 1), "Labour Day", "Fête du Travail"],
    [monday(year, 10, 2), "Thanksgiving", "Action de grâces"],
    [at(year, 12, 25), "Christmas Day", "Jour de Noël"],
  ];
  return list.map(([time, en, fr]) => ({ time, date: iso(time), en, fr }));
}

/** Tells whether a day is worked, and names the holiday that stops it. */
function calendar(easter, extra) {
  const years = new Map();
  const added = new Map(extra.map((time) => [time, { time, date: iso(time), en: "Day you added", fr: "Jour que vous avez ajouté" }]));
  return (time) => {
    const day = weekday(time);
    if (day === 0 || day === 6) return { works: false };
    const year = new Date(time).getUTCFullYear();
    if (!years.has(year)) years.set(year, new Map(quebecHolidays(year, easter).map((h) => [h.time, h])));
    const holiday = years.get(year).get(time) ?? added.get(time);
    return { works: !holiday, holiday };
  };
}

/** Days from start to end. Business days leave out the first day and count the last, like a deadline. */
export function daysBetween(start, end, { easter, extra = [] } = {}) {
  const look = calendar(easter, extra);
  const sign = end < start ? -1 : 1;
  const holidays = [];
  let business = 0;
  for (let time = start; time !== end; ) {
    time += sign * DAY;
    const { works, holiday } = look(time);
    if (works) business += 1;
    if (holiday) holidays.push(holiday);
  }
  return { days: Math.round((end - start) / DAY), businessDays: business * sign, holidays };
}

/** The first day is not counted. Zero gives the date itself, or the next business day if it is not worked. */
export function addBusinessDays(start, count, { easter, extra = [] } = {}) {
  const look = calendar(easter, extra);
  const sign = count < 0 ? -1 : 1;
  const holidays = [];
  let left = Math.abs(count);
  let time = start;
  const step = () => {
    time += sign * DAY;
    inRange(time);
    const { works, holiday } = look(time);
    if (holiday) holidays.push(holiday);
    return works;
  };
  if (left === 0 && !look(time).works) while (!step());
  while (left > 0) if (step()) left -= 1;
  return { time, date: iso(time), holidays };
}
