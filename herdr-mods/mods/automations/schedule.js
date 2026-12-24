// When automations run. A schedule is { kind: "every", minutes } or
// { kind: "at", time: "HH:MM", days: [0-6] } (0 is Sunday), in local time.

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MINUTE = 60000;

export function parseTime(text) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(text ?? "");
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? { hours: Number(m[1]), minutes: Number(m[2]) } : null;
}

export function valid(schedule) {
  if (schedule?.kind === "every") return Number.isInteger(schedule.minutes) && schedule.minutes >= 1 && schedule.minutes <= 43200;
  return schedule?.kind === "at" && Boolean(parseTime(schedule.time)) && schedule.days?.length > 0;
}

// The first run after `now`. With the run before it, "every" keeps its rhythm.
export function nextRun(schedule, now, previous = null) {
  if (schedule.kind === "every") {
    const step = schedule.minutes * MINUTE;
    if (previous === null || previous > now) return now + step;
    return previous + step * (Math.floor((now - previous) / step) + 1);
  }
  const { hours, minutes } = parseTime(schedule.time), today = new Date(now);
  for (let i = 0; i <= 7; i++) {
    const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, hours, minutes);
    if (at.getTime() > now && schedule.days.includes(at.getDay())) return at.getTime();
  }
  return null;
}

export function describe(schedule) {
  if (schedule.kind === "every") {
    const m = schedule.minutes;
    if (m % 60) return `Every ${m === 1 ? "minute" : `${m} minutes`}`;
    return m === 60 ? "Every hour" : `Every ${m / 60} hours`;
  }
  const days = [...schedule.days].sort(), key = days.join("");
  const which = key === "0123456" ? "Every day" : key === "12345" ? "Weekdays" : key === "06" ? "Weekends"
    : [...days.filter((d) => d), ...days.filter((d) => !d)].map((d) => DAY_NAMES[d]).join(", ");
  return `${which} at ${schedule.time}`;
}

export function when(time, now) {
  const at = new Date(time), pad = (n) => String(n).padStart(2, "0");
  const clock = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const away = Math.round((day(at) - day(new Date(now))) / 86400000);
  if (away === 0) return `today ${clock}`;
  if (away === 1) return `tomorrow ${clock}`;
  if (away === -1) return `yesterday ${clock}`;
  if (away > 1 && away < 7) return `${DAY_NAMES[at.getDay()]} ${clock}`;
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${clock}`;
}
