export const SESSION_DURATIONS = [15, 30, 45, 60] as const;
export const MIN_BOOKING_LEAD_MS = 15 * 60 * 1000;
export const MAX_BOOKING_HORIZON_MS = 90 * 24 * 60 * 60 * 1000;

export type LocalTimeCandidate = { instant: string; offset: string };
export type LocalTimeResult =
  | { ok: true; candidates: LocalTimeCandidate[] }
  | { ok: false; error: "invalid_datetime" | "invalid_timezone" | "nonexistent_local_time" };

const LOCAL_MINUTE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function parseLocalMinute(value: string): number[] | null {
  const match = LOCAL_MINUTE.exec(value);
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  const [year, month, day, hour, minute] = parts;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day ||
      date.getUTCHours() !== hour || date.getUTCMinutes() !== minute) return null;
  return parts;
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const absolute = Math.abs(minutes);
  return `${sign}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
}

function offsetAt(epochMs: number, formatter: Intl.DateTimeFormat): number {
  const parts = formatter.formatToParts(new Date(epochMs));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const localAsUtc = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day),
    Number(values.hour), Number(values.minute), Number(values.second));
  return Math.round((localAsUtc - Math.floor(epochMs / 1000) * 1000) / 60_000);
}

/** Finds every real instant that corresponds to a local wall-clock minute in an IANA zone. */
export function getLocalTimeCandidates(localDateTime: string, timeZone: string): LocalTimeResult {
  const parts = parseLocalMinute(localDateTime);
  if (!parts) return { ok: false, error: "invalid_datetime" };

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    });
  } catch {
    return { ok: false, error: "invalid_timezone" };
  }

  const [year, month, day, hour, minute] = parts;
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  const offsets = new Set<number>();
  // Sample both sides of any DST transition near this wall time, then verify candidates exactly.
  for (let delta = -48; delta <= 48; delta += 3) {
    offsets.add(offsetAt(wallAsUtc + delta * 60 * 60 * 1000, formatter));
  }

  const candidates = [...offsets]
    .map((offset) => ({ epochMs: wallAsUtc - offset * 60_000, offset }))
    .filter(({ epochMs }) => {
      const formatted = formatter.formatToParts(new Date(epochMs));
      const values = Object.fromEntries(formatted.map((part) => [part.type, part.value]));
      return Number(values.year) === year && Number(values.month) === month && Number(values.day) === day &&
        Number(values.hour) === hour && Number(values.minute) === minute;
    })
    .sort((a, b) => a.epochMs - b.epochMs)
    .map(({ epochMs, offset }) => ({ instant: new Date(epochMs).toISOString(), offset: formatOffset(offset) }));

  return candidates.length
    ? { ok: true, candidates }
    : { ok: false, error: "nonexistent_local_time" };
}

export type ResolvedTime = { ok: true; instant: string; offset: string } | { ok: false; error: string };

export function resolveLocalDateTime(localDateTime: unknown, timeZone: unknown, utcOffset?: unknown): ResolvedTime {
  if (typeof localDateTime !== "string" || typeof timeZone !== "string" || !timeZone.trim() || timeZone.length > 100) {
    return { ok: false, error: "Enter a valid local date, time, and time zone." };
  }
  if (utcOffset !== undefined && utcOffset !== null && typeof utcOffset !== "string") {
    return { ok: false, error: "Choose a valid UTC offset for this local time." };
  }
  const result = getLocalTimeCandidates(localDateTime, timeZone);
  if (!result.ok) {
    const error = result.error === "invalid_timezone" ? "Enter a valid IANA time-zone identifier."
      : result.error === "nonexistent_local_time" ? "That local time does not exist because of a clock change. Choose another time."
      : "Enter a valid local date and time.";
    return { ok: false, error };
  }
  if (result.candidates.length > 1 && !utcOffset) {
    return { ok: false, error: "That local time occurs twice. Select the intended UTC offset." };
  }
  const selected = utcOffset
    ? result.candidates.find((candidate) => candidate.offset === utcOffset)
    : result.candidates[0];
  if (!selected) return { ok: false, error: "The selected UTC offset does not match this time zone." };
  return { ok: true, instant: selected.instant, offset: selected.offset };
}

export type ValidatedBooking = {
  ok: true;
  startsAt: string;
  endsAt: string;
  durationMinutes: typeof SESSION_DURATIONS[number];
  timeZone: string;
  meetingUrl: string | null;
} | { ok: false; error: string };

export function validateBooking(input: {
  localStart?: unknown;
  timeZone?: unknown;
  utcOffset?: unknown;
  durationMinutes?: unknown;
  meetingUrl?: unknown;
}, nowMs = Date.now()): ValidatedBooking {
  const resolved = resolveLocalDateTime(input.localStart, input.timeZone, input.utcOffset);
  if (!resolved.ok) return resolved;
  if (typeof input.durationMinutes !== "number" || !SESSION_DURATIONS.includes(input.durationMinutes as typeof SESSION_DURATIONS[number])) {
    return { ok: false, error: "Choose a session duration of 15, 30, 45, or 60 minutes." };
  }
  const startsMs = Date.parse(resolved.instant);
  if (startsMs < nowMs + MIN_BOOKING_LEAD_MS) return { ok: false, error: "Sessions must start at least 15 minutes from now." };
  if (startsMs > nowMs + MAX_BOOKING_HORIZON_MS) return { ok: false, error: "Sessions can be scheduled no more than 90 days ahead." };

  let meetingUrl: string | null = null;
  if (input.meetingUrl !== undefined && input.meetingUrl !== null && input.meetingUrl !== "") {
    if (typeof input.meetingUrl !== "string" || input.meetingUrl.length > 2048) return { ok: false, error: "Enter a valid HTTPS meeting link." };
    try {
      const url = new URL(input.meetingUrl.trim());
      if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return { ok: false, error: "Meeting links must use HTTPS and cannot contain credentials." };
      meetingUrl = url.toString();
    } catch {
      return { ok: false, error: "Enter a valid HTTPS meeting link." };
    }
  }

  const endsAt = new Date(startsMs + input.durationMinutes * 60_000).toISOString();
  return {
    ok: true,
    startsAt: resolved.instant,
    endsAt,
    durationMinutes: input.durationMinutes as typeof SESSION_DURATIONS[number],
    timeZone: input.timeZone as string,
    meetingUrl,
  };
}

export function hasOnlyKeys(value: Record<string, unknown>, allowedKeys: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowedKeys.includes(key));
}

export function localDateTimeForInstant(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}
