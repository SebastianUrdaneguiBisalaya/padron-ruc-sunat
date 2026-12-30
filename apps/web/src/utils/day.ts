/** The platform shows and asks for every date in this time zone. */
export const timeZone = "America/Lima";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day in Lima, such as `2026-12-31`. Sweden writes the dates like this. */
export const dayOf = (date: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone }).format(date);

export const today = () => dayOf(new Date());

/** The midnight of a day where the browser is, as calendars need it. Undefined if it is not a day. */
export function toDate(day: string): Date | undefined {
  const [, year, month, date] = DAY.exec(day) ?? [];
  if (!year || !month || !date) return undefined;
  const result = new Date(Number(year), Number(month) - 1, Number(date));
  return toDay(result) === day ? result : undefined;
}

const pad = (value: number, length: number) => String(value).padStart(length, "0");

/** The opposite of `toDate`. */
export const toDay = (date: Date) =>
  [pad(date.getFullYear(), 4), pad(date.getMonth() + 1, 2), pad(date.getDate(), 2)].join("-");
