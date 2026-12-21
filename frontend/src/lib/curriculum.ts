import { createHash } from "node:crypto";
import course from "@/data/course.json";

import l01 from "@/data/lessons/week-01.json";
import l02 from "@/data/lessons/week-02.json";
import l03 from "@/data/lessons/week-03.json";
import l04 from "@/data/lessons/week-04.json";
import l05 from "@/data/lessons/week-05.json";
import l06 from "@/data/lessons/week-06.json";
import l07 from "@/data/lessons/week-07.json";
import l08 from "@/data/lessons/week-08.json";
import l09 from "@/data/lessons/week-09.json";
import l10 from "@/data/lessons/week-10.json";
import l11 from "@/data/lessons/week-11.json";
import l12 from "@/data/lessons/week-12.json";
import l13 from "@/data/lessons/week-13.json";

import q01 from "@/data/quizzes/week-01.json";
import q02 from "@/data/quizzes/week-02.json";
import q03 from "@/data/quizzes/week-03.json";
import q04 from "@/data/quizzes/week-04.json";
import q05 from "@/data/quizzes/week-05.json";
import q06 from "@/data/quizzes/week-06.json";
import q07 from "@/data/quizzes/week-07.json";
import q08 from "@/data/quizzes/week-08.json";
import q09 from "@/data/quizzes/week-09.json";
import q10 from "@/data/quizzes/week-10.json";
import q11 from "@/data/quizzes/week-11.json";
import q12 from "@/data/quizzes/week-12.json";
import q13 from "@/data/quizzes/week-13.json";

export type CourseDay = {
  day: number;
  title: string;
  concepts: string;
  hook: string;
  visual: string;
  guided: string;
  task: string;
  mcqFocus: string;
  watchOut: string;
  businessBrief: string;
  steps: string;
  deliverable: string;
  quizFocus: string;
  kind: "lesson" | "boss" | "project";
  week: number;
  world: string;
  minutes: number;
  xp: number;
};

export type LessonSection = {
  heading: string;
  body: string;
};

export type LessonExample = {
  title: string;
  scenario: string;
  input: string;
  steps: string[];
  result: string;
};

export type DayLesson = {
  day: number;
  summary: string;
  sections: LessonSection[];
  example: LessonExample;
  commonMistake: string;
  keyTakeaways: string[];
};

export type QuizQuestion = {
  id: string;
  q: string;
  o: string[];
  a: number;
  e: string;
};

type QuizDayEntry = {
  day: number;
  questions: QuizQuestion[];
};

const courseDays = course as CourseDay[];

const lessonMap = new Map<number, DayLesson>(
  [l01, l02, l03, l04, l05, l06, l07, l08, l09, l10, l11, l12, l13]
    .flat()
    .map((item) => [item.day, item as DayLesson])
);

const quizMap = new Map<number, QuizQuestion[]>(
  [q01, q02, q03, q04, q05, q06, q07, q08, q09, q10, q11, q12, q13]
    .flat()
    .map((item) => [item.day, (item as QuizDayEntry).questions])
);

export const QUESTIONS_PER_STUDENT = 5;

export function getCourseDay(day: number): CourseDay | null {
  if (!Number.isInteger(day) || day < 1 || day > 90) return null;
  return courseDays[day - 1] ?? null;
}

export function getDayLesson(day: number): DayLesson | null {
  return lessonMap.get(day) ?? null;
}

export function getAllLessonsSummary(): Array<
  Pick<
    CourseDay,
    | "day"
    | "title"
    | "kind"
    | "week"
    | "world"
    | "xp"
    | "minutes"
    | "businessBrief"
    | "steps"
    | "deliverable"
    | "watchOut"
  > & { summary: string }
> {
  return courseDays.map((c) => ({
    day: c.day,
    title: c.title,
    kind: c.kind,
    week: c.week,
    world: c.world,
    xp: c.xp,
    minutes: c.minutes,
    businessBrief: c.businessBrief,
    steps: c.steps,
    deliverable: c.deliverable,
    watchOut: c.watchOut,
    summary: lessonMap.get(c.day)?.summary ?? "",
  }));
}

export function getQuizBankForDay(day: number): QuizQuestion[] {
  return quizMap.get(day) ?? [];
}

function seededPrng(seedText: string): () => number {
  const hash = createHash("sha256").update(seedText).digest();
  let state = hash.readUInt32BE(0) || 1;
  return () => {
    // xorshift32
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

/**
 * Deterministically picks 5 distinct questions out of the 20-question bank for a given student & day.
 * Different students (different learnerId) receive different 5-question draws.
 */
export function selectStudentQuizQuestions(
  learnerId: string,
  day: number,
  attemptOffset = 0,
  count = QUESTIONS_PER_STUDENT
): QuizQuestion[] {
  const bank = getQuizBankForDay(day);
  if (bank.length <= count) return bank;

  const indices = bank.map((_, i) => i);
  const rand = seededPrng(`${learnerId}:day-${day}:attempt-${attemptOffset}`);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, count).map((idx) => bank[idx]);
}

export function maxQuizXpForDay(courseDay: CourseDay | null): number {
  if (!courseDay) return 50;
  if (courseDay.kind === "boss") return courseDay.xp; // 150
  return 50; // lesson (100 = 50 practice + 50 quiz), project (300 = 250 practice + 50 quiz)
}

export function maxPracticeXpForDay(courseDay: CourseDay | null): number {
  if (!courseDay) return 50;
  if (courseDay.kind === "project") return 250;
  if (courseDay.kind === "boss") return 0;
  return 50;
}
