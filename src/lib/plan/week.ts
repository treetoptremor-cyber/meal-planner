// Week arithmetic on calendar dates (YYYY-MM-DD). Shared by server and browser code.
import { addDays, daysBetween } from "@/lib/pantry/amounts";

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** 0 for Monday to 6 for Sunday. */
export const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

export const mondayOf = (date: string) => addDays(date, -weekday(date));

export const weekDates = (monday: string) => DAY_NAMES.map((_, index) => addDays(monday, index));

export const dayName = (date: string) => DAY_NAMES[weekday(date)];

export const dayIndex = (monday: string, date: string) => daysBetween(monday, date);
