export type TopicDiagramResult = {
  url: string;
  alt: string;
  caption: string;
};

const PALETTE = {
  ink: "#23364a",
  muted: "#607487",
  line: "#cbd5df",
  pale: "#f5f8fa",
  mint: "#d9eee5",
  green: "#287b61",
  gold: "#fff0c2",
  orange: "#e8a900",
  blue: "#e3edf8",
  red: "#f9e2dc",
} as const;

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function short(value: string, max = 112): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function svgText(
  x: number,
  y: number,
  value: string,
  size = 18,
  color: string = PALETTE.ink,
  weight = 400,
  anchor = "start"
): string {
  return `<text x="${x}" y="${y}" font-family="Arial, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${color}">${esc(value)}</text>`;
}

function svgBox(
  x: number,
  y: number,
  w: number,
  h: number,
  fill = "#ffffff",
  stroke: string = PALETTE.line,
  rx = 10
): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
}

function spreadsheetGrid(mode: "row" | "column" | "cell" | "range"): string {
  const x0 = 95;
  const y0 = 265;
  const rowH = 47;
  const colW = 190;
  const headers = ["Order ID", "Customer", "Product", "Order Date", "Sales (Rs)"];
  const rows = [
    ["1001", "Ravi Kumar", "Notebook", "17-Dec-2026", "2,500"],
    ["1002", "Priya Sharma", "Pen Set", "17-Dec-2026", "180"],
    ["1003", "Amit Verma", "Backpack", "18-Dec-2026", "1,200"],
    ["1004", "Sneha Iyer", "Water Bottle", "18-Dec-2026", "350"],
  ];

  let out = `<rect x="${x0}" y="${y0}" width="${colW * 5}" height="${rowH * 5}" rx="7" fill="#fff" stroke="${PALETTE.line}" stroke-width="2"/>`;
  out += `<rect x="${x0}" y="${y0}" width="${colW * 5}" height="${rowH}" fill="${PALETTE.mint}"/>`;

  for (let c = 0; c < 5; c++) {
    const active = mode === "column" && c === 2;
    if (active) {
      out += `<rect x="${x0 + c * colW}" y="${y0}" width="${colW}" height="${rowH * 5}" fill="${PALETTE.gold}" stroke="${PALETTE.orange}" stroke-width="3"/>`;
    }
    out += svgText(
      x0 + c * colW + colW / 2,
      y0 + 30,
      headers[c],
      16,
      PALETTE.ink,
      700,
      "middle"
    );
  }

  rows.forEach((row, r) => {
    const y = y0 + (r + 1) * rowH;
    const activeRow = mode === "row" && r === 0;
    if (activeRow) {
      out += `<rect x="${x0}" y="${y}" width="${colW * 5}" height="${rowH}" fill="${PALETTE.gold}" stroke="${PALETTE.orange}" stroke-width="3"/>`;
    }
    row.forEach((value, c) => {
      const activeCell = mode === "cell" && r === 0 && c === 2;
      const activeRangeCell = mode === "range" && r <= 1 && c >= 0 && c <= 2;
      if (activeCell || activeRangeCell) {
        out += `<rect x="${x0 + c * colW}" y="${y}" width="${colW}" height="${rowH}" fill="${PALETTE.gold}" stroke="${PALETTE.orange}" stroke-width="${activeCell ? 4 : 2}"/>`;
      }
      out += svgText(
        x0 + c * colW + colW / 2,
        y + 29,
        value,
        16,
        activeCell || activeRow || activeRangeCell ? "#6d4b00" : PALETTE.ink,
        activeCell || activeRow ? 700 : 400,
        "middle"
      );
    });
  });

  for (let c = 1; c < 5; c++) {
    out += `<path d="M${x0 + c * colW} ${y0}V${y0 + rowH * 5}" stroke="${PALETTE.line}"/>`;
  }
  for (let r = 1; r < 5; r++) {
    out += `<path d="M${x0} ${y0 + r * rowH}H${x0 + colW * 5}" stroke="${PALETTE.line}"/>`;
  }

  const note =
    mode === "row"
      ? "ROW 2 = ONE COMPLETE ORDER RECORD"
      : mode === "column"
      ? "PRODUCT COLUMN = ONE FIELD FOR EVERY ORDER"
      : mode === "cell"
      ? "CELL C2 = ONE SINGLE VALUE"
      : "RANGE A2:C3 = A GROUP OF SELECTED CELLS";
  out += svgText(95, 535, note, 17, PALETTE.green, 700);
  return out;
}

/**
 * Generates a worked-example SVG diagram tailored to data-analytics lesson headings
 * and explanations. Returns null when no concept diagram matches so unrelated
 * advanced modules stay clutter-free.
 */
export function getTopicDiagram(
  headingText: string,
  explanationText: string,
  exampleText = ""
): TopicDiagramResult | null {
  const heading = headingText.toLowerCase();
  const label = esc(headingText.toUpperCase());
  const description = esc(short(explanationText, 108));
  const footerText = esc(short(exampleText || explanationText, 122));

  let drawing = "";

  if (heading.includes("data vs. information") || heading.includes("what is data") || heading.includes("what is information") || heading.includes("what is an insight")) {
    const stages = [
      ["RAW DATA", "Order #401 · Rs 850", "Unprocessed facts"],
      ["INFORMATION", "May Total · Rs 4,20,000", "Grouped summary"],
      ["INSIGHT", "Evening demand dropped", "Meaning + action"],
    ];
    stages.forEach((c, i) => {
      const x = 85 + i * 365;
      drawing +=
        svgBox(
          x,
          280,
          320,
          185,
          i === 0 ? PALETTE.blue : i === 2 ? PALETTE.mint : "#fff",
          PALETTE.line,
          14
        ) +
        svgText(x + 160, 325, c[0], 19, PALETTE.green, 700, "middle") +
        svgText(x + 160, 380, c[1], 19, PALETTE.ink, 700, "middle") +
        svgText(x + 160, 425, c[2], 15, PALETTE.muted, 500, "middle");
      if (i < 2) {
        drawing += svgText(x + 340, 380, "→", 30, PALETTE.green, 700, "middle");
      }
    });
    drawing += svgText(
      600,
      532,
      "RAW FACTS BECOME USEFUL WHEN ORGANISED AND INTERPRETED",
      16,
      PALETTE.green,
      700,
      "middle"
    );
  } else if (
    heading.includes("analysis cycle") ||
    heading.includes("question -> table") ||
    heading.includes("tool map") ||
    heading.includes("step 1 — ask") ||
    heading.includes("step 2 — collect") ||
    heading.includes("step 3 — clean") ||
    heading.includes("step 4 — analyse") ||
    heading.includes("step 5 — visualise") ||
    heading.includes("step 6 — decide") ||
    heading.includes("what is data analysis") ||
    heading.includes("why businesses analyse") ||
    heading.includes("business question") ||
    heading.includes("what does a data analyst do") ||
    heading.includes("excel and sql") ||
    heading.includes("python, bi tools")
  ) {
    if (
      heading.includes("tool map") ||
      heading.includes("excel and sql") ||
      heading.includes("python, bi tools")
    ) {
      const tools = [
        ["EXCEL / SHEETS", "Fast tables & pivots", "Up to ~100k rows"],
        ["SQL", "Query relational DBs", "Joins & aggregates"],
        ["PYTHON", "Automate & model", "Pandas & EDA"],
        ["POWER BI", "Interactive dashboards", "Executive KPIs"],
      ];
      tools.forEach((t, i) => {
        const x = 85 + i * 270;
        drawing +=
          svgBox(x, 280, 240, 185, i === 0 ? PALETTE.mint : "#fff", PALETTE.line, 12) +
          svgText(x + 120, 325, t[0], 16, PALETTE.green, 700, "middle") +
          svgText(x + 120, 372, t[1], 16, PALETTE.ink, 700, "middle") +
          svgText(x + 120, 418, t[2], 14, PALETTE.muted, 500, "middle");
      });
      drawing += svgText(
        600,
        532,
        "CHOOSE TOOLS BY DATA SIZE AND BUSINESS TASK",
        16,
        PALETTE.green,
        700,
        "middle"
      );
    } else {
      const stages = ["ASK", "COLLECT", "CLEAN", "ANALYSE", "VISUALISE", "DECIDE"];
      const sub = ["Question", "Records", "Quality", "Patterns", "Chart", "Action"];
      stages.forEach((v, i) => {
        const x = 75 + i * 180;
        drawing +=
          svgBox(x, 315, 155, 105, i === 0 ? PALETTE.mint : "#fff", PALETTE.line, 12) +
          svgText(x + 77, 358, v, 16, PALETTE.green, 700, "middle") +
          svgText(x + 77, 392, sub[i], 14, PALETTE.muted, 500, "middle");
        if (i < 5) {
          drawing += svgText(x + 166, 376, "→", 24, PALETTE.green, 700, "middle");
        }
      });
      drawing += svgText(
        600,
        532,
        "FOLLOW THE EVIDENCE FROM A CLEAR QUESTION TO A BUSINESS ACTION",
        16,
        PALETTE.green,
        700,
        "middle"
      );
    }
  } else if (
    heading.includes("types of analytics") ||
    heading.includes("descriptive") ||
    heading.includes("diagnostic")
  ) {
    const cards = [
      ["DESCRIPTIVE", "What happened?", "May revenue: Rs 4.2L"],
      ["DIAGNOSTIC", "Why did it happen?", "Late-evening order drop"],
      ["PREDICTIVE", "What may happen?", "Churn forecast"],
      ["PRESCRIPTIVE", "What should we do?", "Waive fee > Rs 499"],
    ];
    cards.forEach((c, i) => {
      const x = 85 + i * 270;
      drawing +=
        svgBox(x, 275, 240, 185, i === 0 ? PALETTE.mint : "#fff", PALETTE.line, 12) +
        svgText(x + 120, 318, c[0], 15, PALETTE.green, 700, "middle") +
        svgText(x + 120, 365, c[1], 16, PALETTE.ink, 700, "middle") +
        svgText(x + 120, 415, c[2], 14, PALETTE.muted, 500, "middle");
    });
    drawing += svgText(
      600,
      532,
      "FOUR ANALYTICAL QUESTIONS · FROM HINDSIGHT TO DECISION",
      16,
      PALETTE.green,
      700,
      "middle"
    );
  } else if (
    heading.includes("spreadsheet anatomy") ||
    heading.includes("tidy data") ||
    /^rows?$/.test(heading) ||
    /^columns?$/.test(heading) ||
    heading.includes("cells and ranges") ||
    heading.includes("one variable per column") ||
    heading.includes("one observation per row") ||
    heading.includes("consistent values")
  ) {
    const mode = /^rows?$/.test(heading) || heading.includes("one observation per row")
      ? "row"
      : /^columns?$/.test(heading) || heading.includes("one variable per column")
      ? "column"
      : "range";
    drawing = spreadsheetGrid(mode);
  } else if (
    heading.includes("structured vs. unstructured") ||
    heading.includes("structured data") ||
    heading.includes("unstructured data") ||
    heading.includes("why structure matters")
  ) {
    drawing =
      svgBox(95, 270, 470, 215, "#fff", PALETTE.line, 14) +
      svgBox(635, 270, 470, 215, "#fff", PALETTE.line, 14) +
      svgText(330, 315, "STRUCTURED DATA", 18, PALETTE.green, 700, "middle") +
      svgText(870, 315, "UNSTRUCTURED DATA", 18, PALETTE.green, 700, "middle") +
      svgBox(135, 340, 390, 110, PALETTE.mint, PALETTE.line, 8) +
      svgText(330, 385, "Order_ID | Date | Price | Paid", 16, PALETTE.ink, 600, "middle") +
      svgText(330, 420, "Fixed rows & typed columns", 14, PALETTE.muted, 500, "middle") +
      svgBox(675, 340, 390, 110, PALETTE.blue, PALETTE.line, 8) +
      svgText(870, 385, "Chat logs · PDFs · Photos", 16, PALETTE.ink, 600, "middle") +
      svgText(870, 420, "No fixed table schema", 14, PALETTE.muted, 500, "middle") +
      svgText(
        600,
        532,
        "EXTRACT STRUCTURED FIELDS BEFORE ANALYSING UNSTRUCTURED SOURCES",
        15,
        PALETTE.muted,
        700,
        "middle"
      );
  } else if (
    heading.includes("categorical vs. numerical") ||
    heading.includes("nominal") ||
    heading.includes("ordinal") ||
    heading.includes("discrete") ||
    heading.includes("continuous") ||
    heading.includes("choosing the right treatment") ||
    heading.includes("difference matters")
  ) {
    drawing =
      svgBox(105, 265, 470, 225, "#fff", PALETTE.line, 14) +
      svgBox(625, 265, 470, 225, "#fff", PALETTE.line, 14) +
      svgText(340, 310, "CATEGORICAL (NOMINAL / ORDINAL)", 17, PALETTE.green, 700, "middle") +
      svgText(860, 310, "NUMERICAL (DISCRETE / CONTINUOUS)", 17, PALETTE.green, 700, "middle");
    ["Nominal: UPI, Card, Cash (No order)", "Ordinal: Low < Medium < High (Ranked)"].forEach(
      (v, i) => {
        drawing +=
          svgBox(140, 340 + i * 62, 400, 46, i === 0 ? PALETTE.mint : PALETTE.gold, PALETTE.line, 8) +
          svgText(340, 369 + i * 62, v, 15, PALETTE.ink, 600, "middle");
      }
    );
    ["Discrete: 3 items, 2 returns (Counts)", "Continuous: 1.45 kg, 28.4 min (Measured)"].forEach(
      (v, i) => {
        drawing +=
          svgBox(660, 340 + i * 62, 400, 46, i === 0 ? PALETTE.blue : "#f5f8fa", PALETTE.line, 8) +
          svgText(860, 369 + i * 62, v, 15, PALETTE.ink, 600, "middle");
      }
    );
    drawing += svgText(
      600,
      532,
      "CHOOSE AGGREGATIONS AND CHARTS BASED ON VARIABLE TYPE",
      15,
      PALETTE.muted,
      700,
      "middle"
    );
  } else if (
    heading.includes("storage data types") ||
    heading === "text" ||
    heading === "numbers" ||
    heading.includes("dates and boolean")
  ) {
    drawing =
      svgBox(100, 270, 455, 195, "#fff", PALETTE.line, 14) +
      svgBox(645, 270, 455, 195, "#fff", PALETTE.line, 14) +
      svgText(327, 315, "NUMBER vs TEXT-NUMBER TRAP", 17, PALETTE.green, 700, "middle") +
      svgText(327, 368, "450  (Sums cleanly)", 22, PALETTE.green, 700, "middle") +
      svgText(327, 415, "'450 or 'free'  (Skipped by SUM!)", 18, "#a14e3f", 600, "middle") +
      svgText(872, 315, "DATE & BOOLEAN FIELDS", 17, PALETTE.green, 700, "middle") +
      svgBox(680, 345, 175, 64, PALETTE.blue, PALETTE.line, 9) +
      svgBox(885, 345, 180, 64, PALETTE.mint, PALETTE.line, 9) +
      svgText(767, 384, "2026-05-06", 19, PALETTE.ink, 700, "middle") +
      svgText(975, 384, "TRUE / FALSE", 18, PALETTE.green, 700, "middle") +
      svgText(
        600,
        532,
        "CONSISTENT COLUMN TYPES PREVENT SILENT FORMULA ERRORS",
        16,
        PALETTE.muted,
        700,
        "middle"
      );
  } else if (
    heading.includes("formula") ||
    heading.includes("equals sign") ||
    heading === "operators" ||
    heading.includes("reference") ||
    heading.includes("sum and average") ||
    heading.includes("min and max") ||
    heading.includes("count and counta") ||
    heading === "if" ||
    heading.includes("and and or") ||
    heading.includes("decision-making") ||
    heading.includes("logical checks") ||
    heading.includes("sumif") ||
    heading.includes("countif") ||
    heading === "criteria" ||
    heading.includes("calculation order") ||
    heading.includes("use brackets") ||
    heading.includes("check your results")
  ) {
    const formula = heading.includes("absolute")
      ? "=B2 * $F$1    (Locks cell F1 when dragged down)"
      : heading.includes("relative")
      ? "=B2 * C2      (Shifts to =B3*C3 when copied down)"
      : heading.includes("mixed")
      ? "=$B2 * C$1    (Locks column B and row 1)"
      : heading.includes("logical") || heading.includes("if,") || heading === "if" || heading.includes("and and or")
      ? '=IF(AND(B2>100, C2>5000), "Review", "OK")'
      : heading.includes("sumif") || heading.includes("countif")
      ? '=SUMIF(A2:A100, "North", C2:C100)  |  =COUNTIF(D2:D100, "Returned")'
      : "=SUM(C2:C20)  |  =AVERAGE(C2:C20)  |  =MIN(C2:C20)  |  =MAX(C2:C20)";
    drawing =
      svgBox(100, 270, 1000, 210, "#fff", PALETTE.line, 14) +
      svgText(140, 315, "SPREADSHEET FORMULA BAR", 16, PALETTE.muted, 700) +
      svgBox(135, 342, 930, 74, PALETTE.blue, PALETTE.line, 8) +
      svgText(160, 388, formula, 21, PALETTE.green, 700) +
      svgText(
        140,
        452,
        "INPUT RANGE / LOCKED CELL ($)  →  FUNCTION / CONDITION  →  DYNAMIC RESULT",
        16,
        PALETTE.ink,
        700
      ) +
      svgText(
        600,
        532,
        "TEST FORMULAS ON SAMPLE ROWS AND CHECK DOLLAR-SIGN LOCKS BEFORE COPYING",
        15,
        PALETTE.muted,
        700,
        "middle"
      );
  } else if (
    heading.includes("sort") ||
    heading.includes("filter") ||
    heading.includes("conditional formatting") ||
    heading.includes("data validation") ||
    heading.includes("highlight rules") ||
    heading.includes("data bars") ||
    heading.includes("colour scales") ||
    heading.includes("top and bottom") ||
    heading.includes("dropdown lists") ||
    heading.includes("format as a table") ||
    heading.includes("multiple conditions") ||
    heading.includes("selected range") ||
    heading.includes("headers clear") ||
    heading.includes("duplicates")
  ) {
    const isValidation = heading.includes("validation");
    const isFilter = heading.includes("filtering");
    drawing =
      svgBox(100, 260, 1000, 240, "#fff", PALETTE.line, 12) +
      `<rect x="101" y="261" width="998" height="48" fill="${PALETTE.mint}"/>`;
    ["Salesperson", "Region", "Revenue", "Status"].forEach((v, i) => {
      drawing += svgText(220 + i * 245, 292, v, 17, PALETTE.ink, 700, "middle");
    });
    const vals = [
      ["Priya", "North", "92,000", "Top 2 ✓"],
      ["Asha", "North", "58,000", "Standard"],
      ["Kiran", "South", "88,000", "Top 2 ✓"],
      ["Rohan", "South", "45,000", "Hidden by filter"],
    ];
    vals.forEach((row, r) => {
      const highlight = r === 0 || r === 2;
      const dimmed = isFilter && r === 3;
      if (highlight) {
        drawing += `<rect x="102" y="${309 + r * 47}" width="996" height="46" fill="${PALETTE.gold}"/>`;
      }
      row.forEach((v, c) => {
        drawing += svgText(
          220 + c * 245,
          339 + r * 47,
          v,
          15,
          dimmed ? "#9aa6b8" : highlight ? "#6d4b00" : PALETTE.ink,
          highlight ? 700 : 400,
          "middle"
        );
      });
    });
    drawing += svgText(
      600,
      535,
      isValidation
        ? "DROPDOWN LISTS [NORTH, SOUTH, EAST, WEST] BLOCK TYPOS AT ENTRY TIME"
        : isFilter
        ? "FILTERS HIDE NON-MATCHING ROWS WITHOUT DELETING SOURCE DATA"
        : "MULTI-LEVEL SORT + CONDITIONAL FORMATTING SPOTLIGHT LEADERS SAFELY",
      15,
      PALETTE.green,
      700,
      "middle"
    );
  } else if (
    heading.includes("chart") ||
    heading.includes("visual") ||
    heading.includes("compare categories") ||
    heading.includes("horizontal bars") ||
    heading.includes("histogram") ||
    heading.includes("part-to-whole") ||
    heading.includes("axes") ||
    heading === "legend" ||
    heading.includes("remove clutter") ||
    heading.includes("colour carefully") ||
    heading.includes("spotting hidden spreadsheet traps")
  ) {
    const isHist = heading.includes("histogram");
    const isPie = heading.includes("pie");
    const isAxis = heading.includes("axes");
    drawing =
      svgBox(100, 250, 1000, 260, "#fff", PALETTE.line, 12) +
      svgText(
        135,
        285,
        isAxis
          ? "HONEST Y-AXIS BASELINE (ALWAYS START BARS AT 0)"
          : isHist
          ? "BAR CHART (CATEGORIES) vs. HISTOGRAM (CONTINUOUS BINS)"
          : "MATCH THE VISUAL TO THE ANALYTICAL QUESTION",
        16,
        PALETTE.muted,
        700
      );
    drawing += `<path d="M170 460V315M170 460H1030" stroke="#66798b" stroke-width="2"/>`;
    if (isHist) {
      [55, 115, 155, 110, 60].forEach((h, i) => {
        drawing += `<rect x="${260 + i * 110}" y="${460 - h}" width="108" height="${h}" fill="#79bca6" stroke="#fff" stroke-width="2"/>`;
      });
      drawing += svgText(
        535,
        490,
        "Adjacent numeric bins (no gaps) show distribution shape",
        15,
        PALETTE.muted,
        600,
        "middle"
      );
    } else if (isPie) {
      [175, 130, 85, 50].forEach((w, i) => {
        drawing += `<rect x="240" y="${325 + i * 33}" width="${w * 3.2}" height="24" rx="5" fill="${i === 0 ? "#287b61" : "#8ccbb6"}"/>`;
      });
      drawing += svgText(
        600,
        495,
        "Sorted horizontal bars beat crowded 10-slice pie charts",
        15,
        PALETTE.muted,
        600,
        "middle"
      );
    } else {
      [95, 145, 185, 120].forEach((h, i) => {
        drawing += `<rect x="${245 + i * 180}" y="${460 - h}" width="95" height="${h}" fill="${i === 2 ? "#3c8b70" : "#8ccbb6"}"/>`;
      });
    }
    drawing += svgText(
      600,
      535,
      "COMPARISON -> BAR · TREND -> LINE · RELATIONSHIP -> SCATTER · SPREAD -> HISTOGRAM",
      14,
      PALETTE.green,
      700,
      "middle"
    );
  } else if (
    heading.includes("lookup") ||
    heading.includes("vlookup") ||
    heading.includes("xlookup") ||
    heading.includes("index and match") ||
    heading.includes("index-match") ||
    heading === "match" ||
    heading === "index" ||
    heading.includes("separate datasets") ||
    heading.includes("unique identifiers") ||
    heading.includes("exact match") ||
    heading.includes("approximate match") ||
    heading.includes("missing match") ||
    heading.includes("unmatched") ||
    heading === "iferror"
  ) {
    drawing =
      svgBox(95, 260, 420, 225, "#fff", PALETTE.line, 12) +
      svgBox(685, 260, 420, 225, "#fff", PALETTE.line, 12) +
      svgText(305, 300, "CUSTOMERS TABLE", 18, PALETTE.green, 700, "middle") +
      svgText(895, 300, "ORDERS TABLE", 18, PALETTE.green, 700, "middle");
    [
      ["Customer_ID", "C102"],
      ["City", "Kochi"],
      ["Segment", "Prime"],
    ].forEach((r, i) => {
      drawing +=
        svgText(135, 350 + i * 42, `${r[0]}:`, 16, PALETTE.muted, 600) +
        svgText(340, 350 + i * 42, r[1], 17, PALETTE.ink, 700, "middle");
    });
    [
      ["Order_ID", "ORD-1"],
      ["Customer_ID", "C102"],
      ["City (XLOOKUP)", "Kochi"],
    ].forEach((r, i) => {
      drawing +=
        svgText(725, 350 + i * 42, `${r[0]}:`, 16, PALETTE.muted, 600) +
        svgText(945, 350 + i * 42, r[1], 17, PALETTE.ink, 700, "middle");
    });
    drawing +=
      `<path d="M515 375H675m-12 -10 12 10 -12 10" fill="none" stroke="${PALETTE.green}" stroke-width="4"/>` +
      svgText(
        600,
        535,
        "MATCH EXACT UNIQUE IDs (FALSE / 0) AND FLAG ORPHANS WITH IFERROR",
        15,
        PALETTE.green,
        700,
        "middle"
      );
  } else if (
    heading.includes("pivot") ||
    heading.includes("rows area") ||
    heading.includes("columns area") ||
    heading.includes("values area") ||
    heading.includes("filters area") ||
    heading.includes("cross-tabulation") ||
    heading.includes("sum vs. count") ||
    heading.includes("sum and count") ||
    heading.includes("slicers") ||
    heading.includes("group dates") ||
    heading.includes("refresh")
  ) {
    drawing =
      svgBox(95, 255, 430, 250, "#fff", PALETTE.line, 12) +
      svgBox(620, 255, 485, 250, "#fff", PALETTE.line, 12) +
      svgText(310, 295, "RAW TRANSACTIONS", 18, PALETTE.green, 700, "middle") +
      svgText(860, 295, "PIVOT SUMMARY MATRIX", 18, PALETTE.green, 700, "middle");
    [
      "North · Q1 · 1,000",
      "North · Q1 · 1,500",
      "North · Q2 · 2,000",
      "South · Q1 · 800",
    ].forEach((v, i) => {
      drawing += svgText(135, 345 + i * 38, v, 16, PALETTE.ink, 500);
    });
    drawing += svgText(570, 390, "→", 44, PALETTE.green, 700, "middle");
    [
      "Region     Q1       Q2      Total",
      "North     2,500    2,000    4,500",
      "South       800    1,200    2,000",
      "Total     3,300    3,200    6,500",
    ].forEach((v, i) => {
      drawing += svgText(655, 345 + i * 42, v, 15, PALETTE.ink, i === 0 ? 700 : 500);
    });
    drawing += svgText(
      600,
      535,
      "ROWS + COLUMNS + VALUES (SUM) + SLICERS · CLICK REFRESH AFTER EDITS",
      15,
      PALETTE.green,
      700,
      "middle"
    );
  } else if (
    heading.includes("data-quality") ||
    heading.includes("data quality") ||
    heading.includes("garbage in") ||
    heading.includes("preserve the original") ||
    heading.includes("raw sheet untouched") ||
    heading.includes("duplicates") ||
    heading.includes("trim") ||
    heading.includes("clean") ||
    heading.includes("consistent labels") ||
    heading.includes("blanks") ||
    heading.includes("find and replace") ||
    heading.includes("profile the raw data") ||
    heading.includes("validate the result")
  ) {
    drawing =
      svgBox(95, 255, 455, 235, "#fff", PALETTE.line, 12) +
      svgBox(650, 255, 455, 235, "#fff", PALETTE.line, 12) +
      svgText(320, 295, "RAW DATA (PRESERVED)", 17, "#a14e3f", 700, "middle") +
      svgText(875, 295, "WORKING_CLEAN TAB", 17, PALETTE.green, 700, "middle");
    const raw = [
      ["ORD-10", "  Asha  ", "500"],
      ["ORD-10", "Asha", "500 (dup)"],
      ["ORD-11", "Rohan", "(blank city)"],
    ];
    const clean = [
      ["ORD-10", "Asha", "500"],
      ["ORD-11", "Rohan", "Unknown"],
      ["Log:", "1 dup removed", "TRIM + Flag"],
    ];
    raw.forEach((r, i) =>
      r.forEach((v, c) => {
        drawing += svgText(130 + c * 140, 355 + i * 42, v, 15, "#a14e3f", 500);
      })
    );
    clean.forEach((r, i) =>
      r.forEach((v, c) => {
        drawing += svgText(685 + c * 140, 355 + i * 42, v, 15, PALETTE.green, 600);
      })
    );
    drawing +=
      `<path d="M555 370H640m-12 -9 12 9 -12 9" fill="none" stroke="${PALETTE.green}" stroke-width="4"/>` +
      svgText(
        600,
        535,
        "KEEP RAW TAB LOCKED · TRIM/CLEAN SPACES · LOG EVERY CLEANING STEP",
        15,
        PALETTE.green,
        700,
        "middle"
      );
  } else if (
    heading.includes("multi-tab workbook") ||
    heading.includes("finance kpis") ||
    heading.includes("5-line insight") ||
    heading.includes("total spend") ||
    heading.includes("savings rate") ||
    heading.includes("biggest category") ||
    heading.includes("project rubric") ||
    heading.includes("stretch goal")
  ) {
    drawing =
      svgBox(100, 270, 300, 195, PALETTE.mint, PALETTE.line, 14) +
      svgBox(450, 270, 300, 195, "#fff", PALETTE.line, 14) +
      svgBox(800, 270, 300, 195, "#fff", PALETTE.line, 14) +
      svgText(250, 315, "TOTAL SPEND", 18, PALETTE.green, 700, "middle") +
      svgText(250, 380, "Rs 90,000", 30, PALETTE.ink, 700, "middle") +
      svgText(600, 315, "SAVINGS RATE", 18, PALETTE.green, 700, "middle") +
      svgText(600, 380, "25%", 31, PALETTE.ink, 700, "middle") +
      svgText(950, 315, "BIGGEST CATEGORY", 17, PALETTE.green, 700, "middle") +
      svgText(950, 380, "Rent · 50%", 25, PALETTE.ink, 700, "middle") +
      svgText(
        600,
        535,
        "RAW_DATA  ->  SUMMARY_CALC  ->  DASHBOARD KPIs + 5-LINE INSIGHT NOTE",
        15,
        PALETTE.green,
        700,
        "middle"
      );
  } else {
    return null;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600" viewBox="0 0 1200 600"><rect width="1200" height="600" rx="22" fill="#fbfcfd" stroke="#dce5e8" stroke-width="3"/><rect x="28" y="25" width="275" height="40" rx="10" fill="#e8f3ed"/><text x="48" y="52" font-family="Arial,sans-serif" font-size="19" font-weight="700" fill="#287b61">CONCEPT DIAGRAM</text><text x="45" y="114" font-family="Arial,sans-serif" font-size="32" font-weight="700" fill="#23364a">${label}</text><text x="45" y="156" font-family="Arial,sans-serif" font-size="18" fill="#3c4c5c">${description}</text>${drawing}<rect x="45" y="555" width="1110" height="32" rx="8" fill="#fff5dc" stroke="#f2e5bf"/><text x="65" y="577" font-family="Arial,sans-serif" font-size="14" font-weight="600" fill="#4d4a3c">TAKEAWAY: ${footerText}</text></svg>`;

  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    alt: `Worked visual diagram explaining ${headingText}`,
    caption: `Visual guide · ${headingText}`,
  };
}
