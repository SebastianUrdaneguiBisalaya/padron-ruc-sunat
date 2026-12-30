import { expect, test } from "bun:test";

import { dayOf, toDate, toDay } from "../src/utils/day.ts";

test("the day is the one of Lima, whatever the time zone of the computer", () => {
  expect(dayOf(new Date("2027-01-01T04:59:59Z"))).toBe("2026-12-31");
  expect(dayOf(new Date("2027-01-01T05:00:00Z"))).toBe("2027-01-01");
});

test("a day keeps its value in the calendar", () => {
  for (const day of ["2024-02-29", "2026-12-31", "2027-01-01"]) {
    const date = toDate(day);
    expect(date && toDay(date)).toBe(day);
  }
});

test.each(["", "2026-02-30", "2026-13-01", "31/12/2026", "2026-1-1"])(
  "a link can have something that is not a day: %p",
  (text) => expect(toDate(text)).toBeUndefined(),
);
