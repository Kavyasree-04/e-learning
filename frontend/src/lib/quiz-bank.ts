import courseData from "@/data/course.json";
import { randomInt } from "node:crypto";

type Day = { day: number; week: number; world: string; kind: string; title: string; task: string; mcqFocus: string; quizFocus: string; concepts: string };
export type QuizQuestion = { id: string; q: string; o: string[]; a: number; e: string };
const days = courseData as Day[];
const bank: Record<number, Omit<QuizQuestion, "id">[]> = {
  1: [
    { q: "The CEO says ‘sales feel low.’ What should you do first?", o: ["Build a chart immediately", "Turn it into a measurable question", "Open a spreadsheet and sort", "Predict next quarter"], a: 1, e: "Start with a clear, measurable question before choosing a tool." },
    { q: "Which analysis type describes what happened?", o: ["Descriptive", "Diagnostic", "Predictive", "Prescriptive"], a: 0, e: "Descriptive analysis summarizes what has already happened." },
    { q: "A table of order totals is…", o: ["An insight", "Information", "Raw data", "A recommendation"], a: 2, e: "Data is the recorded values; analysis can turn it into information and insight." },
    { q: "What comes after collecting data in the six-step cycle?", o: ["Decide", "Visualise", "Clean", "Ask"], a: 2, e: "Clean the collected data before analysing it." },
    { q: "Which statement is most useful to an analyst?", o: ["Customers seem unhappy", "Why are things slow?", "Did delivery time rise in Hyderabad in May?", "Sales should be better"], a: 2, e: "A good question names who or what, where, and when." },
  ],
};

function focusChoices(day: Day): string[] {
  const values = (day.mcqFocus || day.quizFocus || day.concepts).split(/[;,]/).map((value) => value.trim()).filter(Boolean);
  return values.length ? values : [day.title];
}

function scenarioForTopic(topic: string): string {
  const text = topic.toLowerCase();
  if (/cycle order|analysis cycle|workflow/.test(text)) return "move from a measurable business question through evidence collection and analysis before deciding what to do";
  if (/data vs information|data vs insight|raw data|insight/.test(text)) return "separate recorded measurements from a conclusion supported by analysis";
  if (/good vs vague|measurable question|business question/.test(text)) return "turn a broad complaint into a testable question with a clear group and time period";
  if (/analyst role|which role/.test(text)) return "decide who should define the question, prepare the data, and communicate the finding";
  if (/descriptive/.test(text)) return "summarize what happened in a completed sales period";
  if (/diagnostic|root cause/.test(text)) return "find why sales changed after an unusual week";
  if (/predictive|forecast|regression/.test(text)) return "estimate next month's demand from prior observations";
  if (/prescriptive|recommend|decision/.test(text)) return "compare possible actions and choose one based on expected impact";
  if (/relative|absolute reference/.test(text)) return "copy a formula down a report while keeping its lookup range fixed";
  if (/sumif/.test(text)) return "total revenue for one selected product category";
  if (/counta/.test(text)) return "count filled cells that may contain either text or numbers";
  if (/xlookup|vlookup|lookup/.test(text)) return "find a customer's region using that customer's unique ID";
  if (/pivot/.test(text)) return "summarize revenue by month and product without writing a formula for each group";
  if (/sort|order by/.test(text)) return "rank the highest-value orders while keeping each row intact";
  if (/filter|where/.test(text)) return "show only orders from a selected city without deleting other rows";
  if (/chart|visuali[sz]|dashboard/.test(text)) return "compare monthly trends clearly without distorting the scale";
  if (/tidy data|data types|nominal|ordinal|discrete|continuous/.test(text)) return "make columns consistent so dates and quantities can be analyzed correctly";
  if (/validation|data quality|duplicate|missing|clean|trim/.test(text)) return "identify and correct inconsistent values before analysis";
  if (/join|inner|left|foreign key|primary key|pk vs fk/.test(text)) return "combine customer records with matching order records while preserving unmatched customers";
  if (/group by|aggregate|having/.test(text)) return "calculate a measure for each product group and filter groups by that measure";
  if (/python|pandas|dataframe|numpy|loop|function|list|dictionary/.test(text)) return "apply the same cleaning operation to each row in a table using a reusable script";
  if (/confidence interval|standard error|sampling|probability/.test(text)) return "describe uncertainty around an estimate from a sample";
  if (/date|time period|day-month/.test(text)) return "parse dates consistently before grouping records by month";
  if (/hypothesis|p-value|ab test|type i|type ii|significance/.test(text)) return "decide whether an observed experiment difference is stronger than random variation";
  if (/precision|recall|f1|auc|classification|churn|model/.test(text)) return "evaluate a model when missing a positive case has a real cost";
  if (/story|scqa|audience|recommendation|presentation/.test(text)) return "present one finding and a clear action to a time-limited executive audience";
  return "choose a defensible next step for the case using evidence before selecting a tool";
}

export function questionsForDay(dayNumber: number): QuizQuestion[] {
  const day = days.find((item) => item.day === dayNumber);
  if (!day) throw new Error("Invalid course day");
  const explicit = bank[dayNumber];
  if (explicit) return explicit.map((question, index) => ({ ...question, id: `day-${dayNumber}-q-${index + 1}` }));

  const topics = day.kind === "project"
    ? days.filter((candidate) => candidate.week === day.week && candidate.kind !== "project").flatMap(focusChoices)
    : focusChoices(day);
  const count = dayNumber === 90 ? 50 : day.kind === "boss" ? 15 : 5;
  const relatedTopics = days.filter((candidate) => candidate.world === day.world && candidate.day !== dayNumber).flatMap(focusChoices);
  const fallbackOptions = [
    "Choose a method before defining the business question",
    "Skip validation and report the first result",
    "Use a visual even when it does not answer the question",
  ];
  return Array.from({ length: count }, (_, index) => {
    const target = topics[index % topics.length];
    const alternatives = [...new Set([...topics, ...relatedTopics, ...fallbackOptions])].filter((topic) => topic !== target);
    const distractors: string[] = [];
    for (let offset = 0; distractors.length < 3; offset++) {
      const candidate = alternatives[(index + offset) % alternatives.length];
      if (candidate && !distractors.includes(candidate)) distractors.push(candidate);
    }
    const options = [...distractors, target];
    return {
      id: `day-${dayNumber}-q-${index + 1}`,
      q: `A Zenvo Mart analyst needs to ${scenarioForTopic(target)}. Which lesson focus best supports that decision?`,
      o: options,
      a: 3,
      e: `This focus is relevant to today's case work. Revisit the lesson card to review the idea.`,
    };
  });
}

export function randomizeOptions(question: QuizQuestion): { options: string[]; optionOrder: number[]; correctOptionIndex: number } {
  const optionOrder = question.o.map((_option, index) => index);
  for (let index = optionOrder.length - 1; index > 0; index--) {
    const swapIndex = randomInt(index + 1);
    [optionOrder[index], optionOrder[swapIndex]] = [optionOrder[swapIndex], optionOrder[index]];
  }
  return {
    options: optionOrder.map((index) => question.o[index]),
    optionOrder,
    correctOptionIndex: optionOrder.indexOf(question.a),
  };
}
