import { slideLessons } from "@/data/lessons";
import type { CourseDay, DayLesson } from "@/lib/curriculum";
import { getTopicDiagram, type TopicDiagramResult } from "@/lib/topic-diagrams";

export type SlideTableData = {
  headers: string[];
  rows: string[][];
};

export type TeachingSlide = {
  id: string;
  groupLabel: string;
  heading: string;
  explanation: string;
  exampleLabel?: string;
  exampleText?: string;
  codeSnippet?: string;
  tableData?: SlideTableData;
  steps?: string[];
  resultText?: string;
  warningText?: string;
  bullets?: string[];
  diagram?: TopicDiagramResult | null;
};

/**
 * Extracts a concise inline formula or code snippet (Excel =..., SQL SELECT/WITH/JOIN, Python/pandas)
 * when present in an explanation or example so learners see syntax highlighted clearly.
 */
function extractCodeOrFormula(text: string): string | undefined {
  if (!text) return undefined;
  const formulaMatch = text.match(/=(?:[A-Z]+\([^;.\n]+\)|\$?[A-Z]+\$?\d+[^;.\n]*)/);
  if (formulaMatch) return formulaMatch[0].trim();

  const sqlMatch = text.match(
    /\b(?:SELECT|WITH|CREATE|INSERT|UPDATE)\b[\s\S]{8,220}?(?:;|$)/i
  );
  if (sqlMatch) return sqlMatch[0].trim();

  const pyMatch = text.match(
    /\b(?:df\.|pd\.|np\.|plt\.|sns\.)[A-Za-z0-9_.\[\]('" ,=:)-]+/
  );
  if (pyMatch) return pyMatch[0].trim();

  return undefined;
}

/**
 * Parses pipe-delimited multi-line sample input (common in worked examples)
 * into a structured table when >= 2 rows share consistent columns.
 */
function parsePipeTable(input: string): SlideTableData | undefined {
  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const pipeLines = lines.filter((l) => l.includes("|"));
  if (pipeLines.length < 2) return undefined;

  const parsed = pipeLines.map((line) =>
    line.split("|").map((cell) => cell.trim())
  );
  const colCount = parsed[0].length;
  if (colCount < 2 || !parsed.every((r) => r.length === colCount)) {
    return undefined;
  }

  const firstLower = parsed[0].join(" ").toLowerCase();
  const looksLikeHeader =
    /id|date|name|product|category|city|region|price|sales|revenue|amount|order|status|paid/.test(
      firstLower
    ) && !/^\d+$/.test(parsed[0][0]);

  if (looksLikeHeader && parsed.length >= 2) {
    return {
      headers: parsed[0],
      rows: parsed.slice(1),
    };
  }

  return {
    headers: Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`),
    rows: parsed,
  };
}

/**
 * Builds an ordered list of single-topic slides for any day (1-90).
 * - Uses detailed topic-by-topic slides from `src/data/lessons.ts` wherever available (Days 1-5, 7-10).
 * - Intelligently structures existing 90-day lesson sections into slides for all remaining days without
 *   removing existing explanations or inventing curriculum content.
 */
export function buildTeachingSlides(
  courseDay: CourseDay,
  lesson: DayLesson
): TeachingSlide[] {
  const slides: TeachingSlide[] = [];
  const structured = slideLessons[courseDay.day];

  // Slide 1: Session Overview (always grounded in courseDay + existing DayLesson summary)
  const scenario = courseDay.hook || courseDay.businessBrief || "";
  slides.push({
    id: `day-${courseDay.day}-overview`,
    groupLabel: "Session Overview",
    heading: courseDay.title.replace("PROJECT: ", ""),
    explanation: lesson.summary,
    exampleLabel: scenario ? "Real-world scenario" : undefined,
    exampleText: scenario || undefined,
    bullets: courseDay.concepts
      ? courseDay.concepts
          .split(/[•·,]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 6)
      : undefined,
  });

  if (structured) {
    // One topic per slide from lessons.ts / structured curriculum
    structured.slides.forEach((group, gIdx) => {
      group.topics.forEach((topic, tIdx) => {
        const tableData = parsePipeTable(topic.example);
        const codeSnippet = tableData
          ? undefined
          : extractCodeOrFormula(topic.example) ||
            extractCodeOrFormula(topic.explanation);
        slides.push({
          id: `day-${courseDay.day}-slide-${gIdx}-${tIdx}`,
          groupLabel: group.title,
          heading: topic.heading,
          explanation: topic.explanation,
          exampleLabel: "Worked example",
          exampleText: topic.example,
          tableData,
          codeSnippet,
          diagram: getTopicDiagram(
            topic.heading,
            topic.explanation,
            topic.example
          ),
        });
      });
    });

    // Preserve any additional detailed sections from the existing 90-day JSON that add extra formulas/scenarios
    lesson.sections.forEach((sec, sIdx) => {
      const codeSnippet = extractCodeOrFormula(sec.body);
      slides.push({
        id: `day-${courseDay.day}-core-${sIdx}`,
        groupLabel: `Deep Dive Concept ${sIdx + 1}`,
        heading: sec.heading,
        explanation: sec.body,
        codeSnippet,
        diagram: getTopicDiagram(
          sec.heading,
          sec.body,
          lesson.example?.result || ""
        ),
      });
    });
  } else {
    // Days 6 and 11–90: one concept section per slide from the existing 90-day lesson JSON
    lesson.sections.forEach((sec, sIdx) => {
      const codeSnippet = extractCodeOrFormula(sec.body);
      slides.push({
        id: `day-${courseDay.day}-concept-${sIdx}`,
        groupLabel: `Concept ${sIdx + 1} of ${lesson.sections.length}`,
        heading: sec.heading,
        explanation: sec.body,
        codeSnippet,
        diagram: getTopicDiagram(
          sec.heading,
          sec.body,
          lesson.example?.result || ""
        ),
      });
    });
  }

  // Worked Example Walkthrough Slide (from existing DayLesson.example)
  if (lesson.example) {
    const tableData = parsePipeTable(lesson.example.input);
    slides.push({
      id: `day-${courseDay.day}-worked-example`,
      groupLabel: "Step-by-Step Walkthrough",
      heading: lesson.example.title,
      explanation: lesson.example.scenario,
      exampleLabel: tableData ? "Dataset sample" : "Sample input / code",
      tableData,
      codeSnippet: tableData ? undefined : lesson.example.input,
      steps: lesson.example.steps,
      resultText: lesson.example.result,
    });
  }

  // Final End-of-Lesson Summary Slide (Common Mistake + Key Takeaways)
  slides.push({
    id: `day-${courseDay.day}-summary`,
    groupLabel: "Lesson Summary",
    heading: "Key Takeaways & Common Pitfall",
    explanation:
      "Review these key takeaways and watch out for the common mistake below before moving on to practice and your quiz.",
    warningText: lesson.commonMistake,
    bullets: lesson.keyTakeaways,
  });

  return slides;
}
