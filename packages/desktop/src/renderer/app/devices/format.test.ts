import { expect, it } from "vitest";
import { until } from "./format.js";
import { when } from "../../i18n/index.js";

/** Hours of the computer, so that the test holds in every time zone. */
const at = (day: number, hour: number) => new Date(2026, 2, day, hour);
const now = at(11, 10).getTime();

it("counts days as a calendar does", () => {
  expect(when("en", at(11, 1).toISOString(), now)).toBe("9 hours ago");
  expect(when("en", at(10, 9).toISOString(), now)).toBe("yesterday");
  // 35 hours ago: the night before the last one.
  expect(when("en", at(9, 23).toISOString(), now)).toBe("2 days ago");
  expect(when("fr", at(9, 23).toISOString(), now)).toBe("avant-hier");
  // The clocks change on March 8 in Canada.
  expect(when("en", at(7, 12).toISOString(), now)).toBe("4 days ago");
  expect(until("en", at(12, 11).toISOString(), now)).toBe("tomorrow");
  expect(until("fr", at(13, 1).toISOString(), now)).toBe("après-demain");
});
