export type WeekDayDot = {
  shortLabel: string;
  dayName: string;
  dateKey: string;
  active: boolean;
  isToday: boolean;
};

export type StreakSummary = {
  currentStreak: number;
  bestStreak: number;
  activeToday: boolean;
  activeDaysThisWeek: number;
  totalActiveDays: number;
  weekDays: WeekDayDot[];
};

const WEEK_LABELS = [
  { shortLabel: "M", dayName: "Mon" },
  { shortLabel: "T", dayName: "Tue" },
  { shortLabel: "W", dayName: "Wed" },
  { shortLabel: "T", dayName: "Thu" },
  { shortLabel: "F", dayName: "Fri" },
  { shortLabel: "S", dayName: "Sat" },
  { shortLabel: "S", dayName: "Sun" },
];

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(base: Date, delta: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta);
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function computeStreakSummary(
  timestamps: Array<string | Date>,
  now: Date = new Date()
): StreakSummary {
  const activeSet = new Set<string>();
  for (const ts of timestamps) {
    const dt = ts instanceof Date ? ts : new Date(ts);
    if (!Number.isNaN(dt.getTime())) {
      activeSet.add(toLocalDateKey(dt));
    }
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDateKey(today);
  const yesterdayKey = toLocalDateKey(addDays(today, -1));
  const activeToday = activeSet.has(todayKey);

  // Current streak stays alive if active today or yesterday
  let currentStreak = 0;
  let cursor: Date | null = activeToday
    ? today
    : activeSet.has(yesterdayKey)
    ? addDays(today, -1)
    : null;

  while (cursor && activeSet.has(toLocalDateKey(cursor))) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  // Best streak across all active calendar days
  const sortedKeys = Array.from(activeSet).sort();
  let bestStreak = 0;
  let run = 0;
  let prevKey: string | null = null;
  for (const key of sortedKeys) {
    if (prevKey && toLocalDateKey(addDays(parseDateKey(prevKey), 1)) === key) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prevKey = key;
  }

  // Monday..Sunday of the current week
  const jsDay = today.getDay(); // 0=Sun..6=Sat
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = addDays(today, mondayOffset);

  const weekDays: WeekDayDot[] = WEEK_LABELS.map((lbl, i) => {
    const dt = addDays(monday, i);
    const dateKey = toLocalDateKey(dt);
    return {
      shortLabel: lbl.shortLabel,
      dayName: lbl.dayName,
      dateKey,
      active: activeSet.has(dateKey),
      isToday: dateKey === todayKey,
    };
  });

  return {
    currentStreak,
    bestStreak,
    activeToday,
    activeDaysThisWeek: weekDays.filter((d) => d.active).length,
    totalActiveDays: activeSet.size,
    weekDays,
  };
}
