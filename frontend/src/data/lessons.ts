export type SlideTopic = {
  heading: string;
  explanation: string;
  example: string;
};

export type LessonSlideGroup = {
  title: string;
  topics: SlideTopic[];
};

export type DetailedSlideLesson = {
  title: string;
  introduction: string;
  slides: LessonSlideGroup[];
  practice: string[];
  reflection: string;
};

const slide = (title: string, topics: SlideTopic[]): LessonSlideGroup => ({
  title,
  topics,
});

// Structured teaching slides ported from the updated curriculum release for Days 1–5 and 7–10.
export const slideLessons: Record<number, DetailedSlideLesson> = {
  1: {
    title: "What is Data Analysis? And The 6 Steps",
    introduction:
      "Data analysis turns raw business records into clear information and evidence-based decisions.",
    slides: [
      slide("Data, Information and Insight", [
        {
          heading: "What is Data?",
          explanation:
            "Data is a collection of raw facts recorded about something. It may be numbers, words, dates, names or observations. On its own, a value may not explain what is happening; it is the evidence an analyst starts with. In a shop, every order amount, product name, purchase date and quantity is data. Analysts collect relevant data before trying to answer a business question.",
          example:
            "Zenvo Mart records Order 101, product Rice, quantity 2, date 12 December and revenue ₹240. These individual recorded values are data.",
        },
        {
          heading: "What is Information?",
          explanation:
            "Information is data that has been organised, grouped or summarised so that it has a clear meaning. Instead of looking at hundreds of separate order rows, an analyst can total the revenue for a day, week, product or store. The organisation gives the raw values context and makes them easier to understand. Information helps a manager see the current situation, but it may not yet explain the reason behind it.",
          example:
            "When Zenvo Mart adds all orders and finds that Monday revenue was ₹50,000, the total is information because the raw transactions have been summarised.",
        },
        {
          heading: "What is an Insight?",
          explanation:
            "An insight is a meaningful finding discovered by examining information and looking for patterns, differences or relationships. A useful insight goes beyond repeating a total: it explains something important that can guide a decision. Analysts should support insights with evidence and avoid claiming a cause when the data only shows a relationship. A strong insight tells the business what deserves attention and why.",
          example:
            "Zenvo Mart finds that weekend revenue is consistently higher and that cold drinks contribute strongly to the increase. This insight may help the manager plan weekend stock.",
        },
      ]),
      slide("Understanding Data Analysis", [
        {
          heading: "What is Data Analysis?",
          explanation:
            "Data analysis is the organised process of asking a question, collecting relevant data, checking and cleaning it, examining it for patterns, presenting what was found and using the evidence to make a decision. It turns raw records into information and insights. The goal is not simply to create charts or calculate totals; the goal is to answer a real question accurately. The method and tools should be chosen only after the question is clear.",
          example:
            "When the Zenvo Mart CEO says sales feel low, an analyst compares sales by date, product and store to find where the change is happening.",
        },
        {
          heading: "Why Businesses Analyse Data",
          explanation:
            "Businesses analyse data because decisions based only on memory or guesses can be misleading. Evidence can show which products sell well, where costs are increasing, whether customers return and whether a change has improved results. Analysis helps teams notice problems earlier, use resources wisely and measure whether an action worked. The result should be understandable to the people who need to make the decision.",
          example:
            "Zenvo Mart can use weekly sales and stock records to decide which products need replenishment before a busy weekend.",
        },
        {
          heading: "Start with a Clear Business Question",
          explanation:
            "A good analysis begins with a specific question that can be answered using available evidence. Vague statements such as 'sales are bad' do not identify what to measure. A useful question defines the measure, the group or product, and the time period. Making the question measurable helps the analyst select the correct data and avoid collecting information that is not needed.",
          example:
            "Instead of 'Why are sales low?', Zenvo Mart asks, 'Which product categories had the largest revenue decrease in December compared with November?'",
        },
      ]),
      slide("The Analysis Cycle: Ask, Collect and Clean", [
        {
          heading: "Step 1 — Ask",
          explanation:
            "The Ask step defines the business problem and the exact question the analysis must answer. The analyst confirms who needs the answer, what decision may follow, which measure matters and what period should be studied. A clear question keeps the work focused and helps everyone agree on what success means before any tool is opened.",
          example:
            "Zenvo Mart defines the question: 'Which store and product category caused the largest fall in weekly revenue?'",
        },
        {
          heading: "Step 2 — Collect",
          explanation:
            "The Collect step gathers the records needed to answer the question. Sources may include sales systems, spreadsheets, customer feedback, inventory records or databases. The analyst checks that the data covers the correct dates and includes the fields needed for the investigation. Collecting more data is not automatically better; the data must be relevant and trustworthy.",
          example:
            "For the sales question, Zenvo Mart collects order date, store, product category, quantity and revenue for the weeks being compared.",
        },
        {
          heading: "Step 3 — Clean",
          explanation:
            "The Clean step checks data quality before calculations are made. Analysts look for missing values, duplicate records, spelling differences, incorrect formats, impossible values and numbers stored as text. They correct issues using documented rules and keep the meaning of the original data intact. Cleaning matters because errors can produce incorrect totals and misleading conclusions.",
          example:
            "Zenvo Mart standardises category names, removes confirmed duplicate orders and checks that dates and revenue values use consistent formats.",
        },
      ]),
      slide("The Analysis Cycle: Analyse, Visualise and Decide", [
        {
          heading: "Step 4 — Analyse",
          explanation:
            "The Analyse step uses calculations, comparisons and methods suited to the question. An analyst may total revenue, compare periods, group results by category, calculate averages or look for unusual changes. The analyst checks whether the result is consistent and whether the data supports the conclusion. Analysis is where patterns are investigated, not where assumptions are treated as facts.",
          example:
            "Zenvo Mart compares this week's revenue with last week's revenue for each store and category to identify the largest decrease.",
        },
        {
          heading: "Step 5 — Visualise",
          explanation:
            "The Visualise step communicates findings through a chart, table or dashboard that makes the important pattern easy to see. The visual should match the question: a line chart can show change over time, while a bar chart can compare categories. Clear labels, units and honest scales help the audience interpret the evidence correctly. A visual supports the explanation; it does not replace it.",
          example:
            "A bar chart compares revenue by product category, making it easy for the manager to spot which category declined most.",
        },
        {
          heading: "Step 6 — Decide",
          explanation:
            "The Decide step turns the evidence into an action or recommendation. The analyst explains what the results mean, what action could address the finding and how the business can measure the outcome. A decision should reflect the strength and limits of the evidence. After the action is taken, the business can collect new data and repeat the cycle to check whether the result improved.",
          example:
            "Zenvo Mart adjusts stock for the affected category, runs a focused promotion and checks next week's sales to see whether the action helped.",
        },
      ]),
      slide("Four Types of Data Analysis", [
        {
          heading: "Descriptive Analysis — What Happened?",
          explanation:
            "Descriptive analysis summarises historical data to show what has already happened. It uses totals, counts, averages, percentages and charts to describe performance. It answers questions about the past or current state, but by itself it does not explain why the result occurred. It is often the first view a manager checks before asking deeper questions.",
          example:
            "Zenvo Mart reports that it sold 500 units last week and generated ₹2,40,000 in revenue.",
        },
        {
          heading: "Diagnostic Analysis — Why Did It Happen?",
          explanation:
            "Diagnostic analysis investigates the reasons or factors connected with a result. Analysts compare groups, time periods and related measures to find where a change may have come from. They look for evidence that helps explain the pattern, while being careful not to confuse correlation with proof of cause. It follows naturally when a descriptive result raises another question.",
          example:
            "After seeing lower revenue, Zenvo Mart compares store visits, stock availability and category sales and finds that one popular product was frequently out of stock.",
        },
        {
          heading: "Predictive and Prescriptive Analysis",
          explanation:
            "Predictive analysis uses historical patterns and other relevant information to estimate what may happen in the future. Prescriptive analysis goes a step further by comparing possible actions and recommending what to do. A prediction is an estimate, not a guarantee, and a recommendation depends on goals, costs and constraints. Together, these methods help a business prepare and choose an action.",
          example:
            "Zenvo Mart estimates next week's demand for a product (predictive), then recommends how many units to reorder to reduce the chance of running out (prescriptive).",
        },
      ]),
      slide("Analyst Roles, Tools and Applying the Learning", [
        {
          heading: "What Does a Data Analyst Do?",
          explanation:
            "A data analyst works with people in a business to understand a question, find the right data, prepare it, analyse the results and communicate useful findings. The role includes checking accuracy, explaining limitations and presenting evidence in a way that helps others act. Analysts may work with sales, finance, operations, marketing, human resources or customer teams. The exact tasks vary, but the purpose is to support better decisions with data.",
          example:
            "A Zenvo Mart analyst works with the sales manager to investigate a revenue drop and presents the findings in a short report.",
        },
        {
          heading: "Excel and SQL",
          explanation:
            "Excel is a spreadsheet tool used to enter, organise, calculate, summarise and visualise data, especially in tables and smaller analyses. SQL is a language used to retrieve and work with data stored in relational databases. Excel is useful for quick calculations, tables and charts, while SQL helps analysts select, filter, join and aggregate records from larger structured datasets. Analysts often use both tools in the same project.",
          example:
            "The analyst uses SQL to retrieve Zenvo Mart orders for December, then uses Excel to check totals and create a summary chart.",
        },
        {
          heading: "Python, BI Tools and the Complete Business Example",
          explanation:
            "Python is a programming language that helps analysts automate repetitive work, clean data, perform analysis and build reusable workflows. Business intelligence tools such as Power BI turn prepared data into interactive reports and dashboards that teams can explore. Tools have different strengths, so analysts choose them according to the task rather than starting with a favourite tool. The complete process still begins with a clear question and ends with a decision supported by evidence.",
          example:
            "For Zenvo Mart's sales investigation, the analyst may use SQL to collect orders, Python to clean a large file, Excel to validate totals and Power BI to share the final dashboard with managers.",
        },
      ]),
    ],
    practice: [
      "Identify 3 business questions Zenvo Mart can answer with sales data.",
      "Classify each question as Descriptive, Diagnostic, Predictive, or Prescriptive.",
      "Walk through Ask -> Collect -> Clean -> Analyse -> Visualise -> Decide for a revenue drop.",
    ],
    reflection:
      "Why must an analyst start with a specific question before opening spreadsheets or SQL?",
  },

  2: {
    title: "Data Types and Spreadsheet Anatomy",
    introduction:
      "Zenvo Mart has a sales sheet, but its dates, prices and product names are mixed up. Before analysing data, we must understand how it is organised.",
    slides: [
      slide("Understanding a spreadsheet", [
        {
          heading: "Rows",
          explanation:
            "A row runs horizontally. It usually represents one record or observation.",
          example: "One row can represent one customer order.",
        },
        {
          heading: "Columns",
          explanation:
            "A column runs vertically. It stores one type of information.",
          example: "A Sales column stores the sales value for each order.",
        },
        {
          heading: "Cells and ranges",
          explanation:
            "A cell is one box in a spreadsheet. A range is a group of selected cells.",
          example: "B2 is one cell. A2:D10 is a range.",
        },
      ]),
      slide("Types of data", [
        {
          heading: "Text",
          explanation:
            "Text contains names, descriptions or labels. It is not normally used directly in arithmetic.",
          example: "Customer name: Ravi.",
        },
        {
          heading: "Numbers",
          explanation:
            "Numbers represent quantities and can be used in calculations.",
          example: "Quantity: 5; Revenue: 2500.",
        },
        {
          heading: "Dates and Boolean values",
          explanation:
            "Dates represent time. Boolean values represent TRUE or FALSE.",
          example: "Order date: 17-12-2026; Returned: TRUE.",
        },
      ]),
      slide("Structured and unstructured data", [
        {
          heading: "Structured data",
          explanation:
            "Structured data follows a consistent format with rows and columns.",
          example: "A sales spreadsheet with Order ID, Date and Revenue.",
        },
        {
          heading: "Unstructured data",
          explanation:
            "Unstructured data does not follow a fixed table format.",
          example: "Customer reviews, emails, photographs and videos.",
        },
        {
          heading: "Why structure matters",
          explanation:
            "Consistent structure makes filtering, sorting and analysis easier.",
          example: "Store every order date in the same date format.",
        },
      ]),
      slide("Nominal and ordinal data", [
        {
          heading: "Nominal data",
          explanation:
            "Nominal data contains categories with no natural order.",
          example: "Payment method: Cash, Card or UPI.",
        },
        {
          heading: "Ordinal data",
          explanation:
            "Ordinal data contains categories that have a meaningful order.",
          example: "Satisfaction: Low, Medium and High.",
        },
        {
          heading: "Choosing the right treatment",
          explanation:
            "Do not calculate averages for category labels. Use counts or meaningful ordered comparisons.",
          example: "Count how many customers selected each payment method.",
        },
      ]),
      slide("Discrete and continuous data", [
        {
          heading: "Discrete data",
          explanation:
            "Discrete data is countable and usually uses whole numbers.",
          example: "Number of products sold: 12.",
        },
        {
          heading: "Continuous data",
          explanation:
            "Continuous data can take any value within a range, including decimals.",
          example: "Product weight: 2.45 kg.",
        },
        {
          heading: "Why the difference matters",
          explanation:
            "The data type affects how values are measured, summarised and displayed.",
          example: "A product count is different from average delivery time.",
        },
      ]),
      slide("Tidy data and formatting", [
        {
          heading: "One variable per column",
          explanation:
            "Each column should contain one type of information.",
          example: "Keep City and State in separate columns.",
        },
        {
          heading: "One observation per row",
          explanation: "Each row should represent one record.",
          example: "Do not place two orders in the same row.",
        },
        {
          heading: "Consistent values",
          explanation: "Use consistent date, number and category formats.",
          example:
            "Do not mix 17-Dec-2026 and 12/17/26 without a clear standard.",
        },
      ]),
    ],
    practice: [
      "Open a sample spreadsheet and identify its rows, columns, cells and ranges.",
      "Format the Price column as currency.",
      "Format the Order Date column as a date.",
      "Find a number stored as text and convert it into a real number.",
      "Check whether each row represents one record.",
    ],
    reflection:
      "Which data type was easiest to recognise? Which formatting problem could create an incorrect analysis?",
  },

  3: {
    title: "Formulas and Functions",
    introduction:
      "Zenvo Mart has hundreds of sales records. Calculating each total manually takes too long. Formulas and functions help analysts calculate accurately and quickly.",
    slides: [
      slide("Formula fundamentals", [
        {
          heading: "What is a formula?",
          explanation:
            "A formula is an instruction that calculates a result using cell references, values and operators.",
          example: "=B2*C2 calculates quantity multiplied by price.",
        },
        {
          heading: "Start with an equals sign",
          explanation: "Spreadsheet formulas normally begin with =.",
          example: "=A2+B2 adds the values in two cells.",
        },
        {
          heading: "Operators",
          explanation:
            "Operators tell the spreadsheet what calculation to perform.",
          example: "+ adds, - subtracts, * multiplies and / divides.",
        },
      ]),
      slide("Cell references", [
        {
          heading: "Relative reference",
          explanation:
            "A relative reference changes when a formula is copied to another cell.",
          example: "=B2*C2 becomes =B3*C3 when copied down.",
        },
        {
          heading: "Absolute reference",
          explanation:
            "An absolute reference stays fixed when copied. Dollar signs lock the column and row.",
          example: "=$B$1*A2 keeps B1 fixed.",
        },
        {
          heading: "Mixed reference",
          explanation:
            "A mixed reference locks either the row or the column.",
          example: "=$B2 locks column B but allows the row to change.",
        },
      ]),
      slide("Basic functions", [
        {
          heading: "SUM and AVERAGE",
          explanation:
            "SUM adds values. AVERAGE calculates their arithmetic mean.",
          example: "=SUM(C2:C20) and =AVERAGE(C2:C20).",
        },
        {
          heading: "MIN and MAX",
          explanation:
            "MIN returns the smallest value. MAX returns the largest value.",
          example: "=MIN(C2:C20) finds the lowest sale.",
        },
        {
          heading: "COUNT and COUNTA",
          explanation:
            "COUNT counts numeric cells. COUNTA counts non-empty cells.",
          example: "=COUNT(C2:C20) counts numeric sales.",
        },
      ]),
      slide("Logical functions", [
        {
          heading: "IF",
          explanation:
            "IF checks a condition and returns one result when true and another when false.",
          example: '=IF(C2>5000,"High","Normal").',
        },
        {
          heading: "AND and OR",
          explanation:
            "AND requires every condition to be true. OR requires at least one condition to be true.",
          example: '=IF(AND(B2>100,C2>5000),"Review","OK").',
        },
        {
          heading: "Decision-making",
          explanation:
            "Logical functions turn business rules into repeatable calculations.",
          example: "Flag orders above a chosen sales threshold.",
        },
      ]),
      slide("Conditional calculations", [
        {
          heading: "SUMIF",
          explanation: "SUMIF adds values that meet one condition.",
          example:
            '=SUMIF(A2:A100,"North",C2:C100) totals North region sales.',
        },
        {
          heading: "COUNTIF",
          explanation: "COUNTIF counts cells that meet one condition.",
          example: '=COUNTIF(D2:D100,"Returned") counts returned orders.',
        },
        {
          heading: "Criteria",
          explanation:
            "A criteria value defines what should be included in the calculation.",
          example: 'Use ">5000" to check values greater than 5,000.',
        },
      ]),
      slide("Order of operations and accuracy", [
        {
          heading: "Calculation order",
          explanation:
            "Spreadsheets follow mathematical precedence, so multiplication and division happen before addition and subtraction.",
          example: "=2+3*4 returns 14.",
        },
        {
          heading: "Use brackets",
          explanation: "Brackets make the intended calculation order clear.",
          example: "=(2+3)*4 returns 20.",
        },
        {
          heading: "Check your results",
          explanation:
            "Test formulas on a few known records and check for unexpected blanks or errors.",
          example:
            "Compare a calculated order total with a manual calculation.",
        },
      ]),
    ],
    practice: [
      "Calculate Revenue as Quantity multiplied by Unit Price.",
      "Use SUM to calculate total revenue.",
      "Use AVERAGE, MIN and MAX on the revenue column.",
      "Use IF to label sales above Rs 5,000 as High.",
      "Use COUNTIF to count returned orders.",
    ],
    reflection:
      "Which formula saved the most time? What could happen if a copied formula uses the wrong cell reference?",
  },

  4: {
    title: "Sort, Filter and Conditional Formatting",
    introduction:
      "Zenvo Mart wants to find its best-selling products and identify unusual sales. Sorting, filtering and formatting make large tables easier to explore.",
    slides: [
      slide("Sorting data", [
        {
          heading: "Ascending sort",
          explanation:
            "Ascending order arranges values from smallest to largest or A to Z.",
          example: "Sort revenue from lowest to highest.",
        },
        {
          heading: "Descending sort",
          explanation:
            "Descending order arranges values from largest to smallest or Z to A.",
          example: "Sort revenue to see the largest orders first.",
        },
        {
          heading: "Sort complete records",
          explanation:
            "Always sort the entire table so values remain attached to the correct record.",
          example: "Do not sort only the Revenue column separately.",
        },
      ]),
      slide("Filtering data", [
        {
          heading: "What is a filter?",
          explanation:
            "A filter temporarily displays only records that meet selected conditions.",
          example: "Show only orders from the South region.",
        },
        {
          heading: "Multiple conditions",
          explanation:
            "Filters can narrow data using more than one field.",
          example: "Show South region orders with revenue above Rs 5,000.",
        },
        {
          heading: "Filtering is not deleting",
          explanation:
            "Filtered-out records are hidden from view, not removed from the dataset.",
          example: "Clear the filter to see every order again.",
        },
      ]),
      slide("Conditional formatting", [
        {
          heading: "Highlight rules",
          explanation:
            "Conditional formatting changes the appearance of cells based on their values.",
          example: "Highlight sales below Rs 500.",
        },
        {
          heading: "Data bars",
          explanation:
            "Data bars show relative magnitude inside cells.",
          example: "Longer bars represent higher sales.",
        },
        {
          heading: "Colour scales and icon sets",
          explanation:
            "Colour scales show value differences using colours. Icon sets use symbols to indicate levels.",
          example: "Green can represent high sales and red low sales.",
        },
      ]),
      slide("Finding important records", [
        {
          heading: "Top and bottom values",
          explanation:
            "Top and bottom rules identify the largest or smallest values.",
          example: "Highlight the top 10 orders by revenue.",
        },
        {
          heading: "Duplicates",
          explanation:
            "Duplicate highlighting helps identify repeated values that may need investigation.",
          example: "Find repeated Order IDs.",
        },
        {
          heading: "Business use",
          explanation:
            "Highlighting makes unusual or important records easier to investigate.",
          example: "Identify unusually high discounts.",
        },
      ]),
      slide("Tables and validation", [
        {
          heading: "Format as a table",
          explanation:
            "Tables provide consistent headers, filters and expanding ranges.",
          example: "Convert the sales data into a named table.",
        },
        {
          heading: "Data validation",
          explanation:
            "Validation controls what users can enter into a cell.",
          example: "Allow only North, South, East or West in a Region field.",
        },
        {
          heading: "Dropdown lists",
          explanation:
            "Dropdown lists reduce spelling differences and inconsistent categories.",
          example:
            "Select a region from a dropdown instead of typing it.",
        },
      ]),
      slide("Avoiding mistakes", [
        {
          heading: "Check the selected range",
          explanation:
            "Apply sorting and formatting to the intended data range.",
          example: "Include every row in the sales table.",
        },
        {
          heading: "Keep headers clear",
          explanation: "Each column should have one clear heading.",
          example: "Use Order Date instead of an empty heading.",
        },
        {
          heading: "Review after changes",
          explanation:
            "Check that sorting, filters and rules have not hidden important records.",
          example: "Clear filters before reporting total row counts.",
        },
      ]),
    ],
    practice: [
      "Sort a sales table by revenue from largest to smallest.",
      "Filter the data to show one region.",
      "Apply data bars to the revenue column.",
      "Highlight the top 10 sales values.",
      "Create a dropdown list for the Region column.",
    ],
    reflection:
      "How can a filter help answer a business question? Why should an analyst avoid sorting only one column?",
  },

  5: {
    title: "Chart Basics and Data Visualisation",
    introduction:
      "The Zenvo Mart manager does not want to read hundreds of rows. They need clear charts that explain what is happening in the business.",
    slides: [
      slide("Why charts matter", [
        {
          heading: "Visual communication",
          explanation:
            "Charts turn numbers into visual patterns that are easier to understand.",
          example: "A chart can show monthly revenue trends.",
        },
        {
          heading: "Choose a question first",
          explanation:
            "The business question should determine the chart type.",
          example: "To compare regions, use a comparison chart.",
        },
        {
          heading: "Keep it clear",
          explanation:
            "A useful chart communicates one main message without unnecessary decoration.",
          example: "Use a clear title and readable labels.",
        },
      ]),
      slide("Bar and column charts", [
        {
          heading: "Compare categories",
          explanation:
            "Bar and column charts compare values across categories.",
          example: "Compare sales across product categories.",
        },
        {
          heading: "Horizontal bars",
          explanation:
            "Horizontal bars are useful when category names are long.",
          example: "Compare revenue across many product names.",
        },
        {
          heading: "Sort for readability",
          explanation:
            "Ordering bars can make the largest and smallest categories easier to identify.",
          example: "Place the highest-revenue region first.",
        },
      ]),
      slide("Line and scatter charts", [
        {
          heading: "Line charts",
          explanation:
            "Line charts show how a value changes over an ordered sequence, often time.",
          example: "Track revenue from January to December.",
        },
        {
          heading: "Scatter charts",
          explanation:
            "Scatter charts show the relationship between two numeric variables.",
          example: "Compare advertising spend with sales revenue.",
        },
        {
          heading: "Interpret carefully",
          explanation:
            "A relationship between two variables does not automatically prove that one caused the other.",
          example:
            "Higher advertising and higher sales may be related, but other factors may matter.",
        },
      ]),
      slide("Histograms and part-to-whole charts", [
        {
          heading: "Histograms",
          explanation:
            "Histograms show the distribution of a numeric variable by grouping values into bins.",
          example:
            "Show how many orders fall into different revenue ranges.",
        },
        {
          heading: "Part-to-whole",
          explanation:
            "Part-to-whole charts show how categories contribute to a total.",
          example: "Show each category's share of total revenue.",
        },
        {
          heading: "Use the right chart",
          explanation:
            "A pie or doughnut chart is most useful when there are a small number of clear categories.",
          example: "Show the revenue share of four regions.",
        },
      ]),
      slide("Chart elements", [
        {
          heading: "Title and labels",
          explanation:
            "A chart title explains its subject. Data labels show values when useful.",
          example: "Monthly Revenue by Region.",
        },
        {
          heading: "Axes and scales",
          explanation:
            "Axes define what is being measured. A misleading scale can distort comparisons.",
          example: "Start a bar chart value axis at zero when appropriate.",
        },
        {
          heading: "Legend",
          explanation:
            "A legend explains the meaning of different colours or series.",
          example: "Use a legend to distinguish regions.",
        },
      ]),
      slide("Avoiding chart junk", [
        {
          heading: "Remove clutter",
          explanation:
            "Unnecessary effects, backgrounds and decorations make charts harder to read.",
          example: "Avoid 3D effects on a simple bar chart.",
        },
        {
          heading: "Use colour carefully",
          explanation:
            "Use colour to communicate meaningful differences, not as decoration.",
          example: "Use one accent colour to highlight a key category.",
        },
        {
          heading: "Write the insight",
          explanation:
            "A chart should be accompanied by a clear statement of what the viewer should notice.",
          example: "North region generated the highest revenue this month.",
        },
      ]),
    ],
    practice: [
      "Create a bar chart comparing revenue by region.",
      "Create a line chart showing monthly revenue.",
      "Create a scatter chart comparing discount and revenue.",
      "Create a chart showing category contribution to total revenue.",
      "Add clear titles, labels and legends where needed.",
    ],
    reflection:
      "Which chart best explains a trend? Which chart best compares categories? What makes a chart difficult to understand?",
  },

  7: {
    title: "Personal Finance Tracker Dashboard",
    introduction:
      "Build a practical finance dashboard from three months of expense data.",
    slides: [
      slide("Project brief: track your money", [
        {
          heading: "Business goal",
          explanation:
            "Build a personal finance dashboard using three months of expenses. The dashboard should help explain where money goes and what action to take.",
          example:
            "Compare food, travel, rent and shopping expenses across three months.",
        },
        {
          heading: "Collect 90+ records",
          explanation:
            "Use your own transactions or the sample data. Each row should represent one expense and include a date, category, amount, payment mode and note.",
          example: "2026-10-04 | Food | ₹450 | UPI | Lunch.",
        },
        {
          heading: "Prepare the data",
          explanation:
            "Check dates and amounts, remove accidental duplicates and use consistent category names. Keep an untouched copy of the raw data.",
          example:
            "Use one category name such as 'Travel', not 'travel', 'Travelling' and 'Trip'.",
        },
      ]),
      slide("Summarise and analyse", [
        {
          heading: "Category summary",
          explanation:
            "Use spreadsheet formulas or a pivot table to calculate total spending for each category.",
          example: "Food ₹8,500; Travel ₹3,200; Rent ₹15,000.",
        },
        {
          heading: "Monthly summary",
          explanation:
            "Group expenses by month to see whether total spending is rising or falling.",
          example:
            "October ₹22,000; November ₹24,500; December ₹21,800.",
        },
        {
          heading: "Use formulas and pivots",
          explanation:
            "Create category and month summaries with formulas, then build at least one pivot table to explore the data.",
          example:
            "A pivot table can show total amount by category and month.",
        },
      ]),
      slide("Build your dashboard", [
        {
          heading: "Trend chart",
          explanation:
            "Use a line chart to show how total expenses change month by month.",
          example: "A line chart highlights a spending increase in November.",
        },
        {
          heading: "Category share chart",
          explanation:
            "Show how spending is divided across categories. Use a clear bar chart or a simple part-to-whole chart.",
          example: "A bar chart makes rent, food and travel easy to compare.",
        },
        {
          heading: "Top spends chart",
          explanation:
            "Highlight the largest expenses or categories so the biggest drivers are visible.",
          example: "Show the five highest individual expenses.",
        },
      ]),
      slide("KPIs and insights", [
        {
          heading: "Total spend",
          explanation: "Add all expense amounts for the selected period.",
          example: "Total spending across three months: ₹68,300.",
        },
        {
          heading: "Savings rate",
          explanation:
            "Calculate the percentage of income left after expenses. Use income data that matches the same period.",
          example: "(Income − Expenses) ÷ Income × 100.",
        },
        {
          heading: "Biggest category",
          explanation:
            "Identify the category with the highest total spending and make it easy to spot on the dashboard.",
          example: "Rent is the biggest category at 35% of total expenses.",
        },
      ]),
      slide("Write the insight note", [
        {
          heading: "Describe the finding",
          explanation:
            "Write what the numbers show using a specific category, month or amount.",
          example: "Food spending increased by ₹1,200 in November.",
        },
        {
          heading: "Explain why it matters",
          explanation:
            "Connect the finding to a personal finance goal. Avoid claiming a cause unless the data supports it.",
          example: "Food is now the second-largest spending category.",
        },
        {
          heading: "Recommend one action",
          explanation:
            "End with one realistic action that can be checked next month.",
          example:
            "Set a weekly food budget and compare actual spending against it.",
        },
      ]),
      slide("Submit and self-score", [
        {
          heading: "Deliverable",
          explanation:
            "Submit an Excel or Google Sheets file containing the dashboard and a five-line insight note.",
          example:
            "Include the cleaned data, summaries, pivot table, charts and dashboard.",
        },
        {
          heading: "Stretch goal",
          explanation:
            "Add a budget-versus-actual alert using conditional formatting. This is an optional extension worth up to 50 XP.",
          example:
            "Highlight a category in red when actual spending exceeds its budget.",
        },
        {
          heading: "Project rubric",
          explanation:
            "Score correctness 30, insight 25, clarity and visuals 20, process 15 and creativity 10, for a total of 100.",
          example:
            "Check calculations first, then clarity, documentation and presentation.",
        },
      ]),
    ],
    practice: [
      "Collect at least 90 expense rows and clean the data types.",
      "Create category and month summaries with formulas and a pivot table.",
      "Build three charts, three KPI cards and a five-line insight note.",
    ],
    reflection:
      "What is the strongest insight in your dashboard? What action would you take based on it?",
  },

  8: {
    title: "Lookup Functions",
    introduction:
      "Zenvo Mart stores customer information and orders in separate tables. Analysts need to connect these tables to understand who placed each order.",
    slides: [
      slide("Why lookups matter", [
        {
          heading: "Separate datasets",
          explanation:
            "Business information is often stored in different tables.",
          example:
            "One table stores customers and another stores orders.",
        },
        {
          heading: "A lookup key",
          explanation:
            "A key is a field used to find matching records between tables.",
          example: "Customer_ID identifies a customer.",
        },
        {
          heading: "Unique identifiers",
          explanation:
            "A reliable key should identify the correct record without ambiguity.",
          example:
            "Customer_ID is safer than matching only customer names.",
        },
      ]),
      slide("VLOOKUP", [
        {
          heading: "What VLOOKUP does",
          explanation:
            "VLOOKUP searches the first column of a table and returns a value from another column in the same row.",
          example: "=VLOOKUP(A2,Customers!A:D,3,FALSE).",
        },
        {
          heading: "Column index",
          explanation:
            "The column index tells VLOOKUP which column to return from the selected table range.",
          example: "3 returns the third column of the selected range.",
        },
        {
          heading: "Exact match",
          explanation:
            "FALSE requests an exact match, which is usually appropriate for IDs.",
          example: "Use FALSE when looking up a Customer_ID.",
        },
      ]),
      slide("XLOOKUP", [
        {
          heading: "What XLOOKUP does",
          explanation:
            "XLOOKUP searches a lookup range and returns a matching value from a return range.",
          example: '=XLOOKUP(A2,Customers!A:A,Customers!C:C,"Not found").',
        },
        {
          heading: "Separate lookup and return ranges",
          explanation:
            "XLOOKUP does not require the return column to be to the right of the lookup column.",
          example:
            "Search Customer_ID in column A and return City from column C.",
        },
        {
          heading: "Missing matches",
          explanation:
            "You can specify a message for values that do not match.",
          example: '"Not found" can identify missing customer records.',
        },
      ]),
      slide("INDEX and MATCH", [
        {
          heading: "MATCH",
          explanation:
            "MATCH finds the position of a value in a range.",
          example: "=MATCH(A2,Customers!A:A,0).",
        },
        {
          heading: "INDEX",
          explanation:
            "INDEX returns a value from a specified position in a range.",
          example:
            "=INDEX(Customers!C:C,5) returns the fifth value in that column.",
        },
        {
          heading: "Combine them",
          explanation:
            "INDEX and MATCH can find a value using a flexible lookup pattern.",
          example: "=INDEX(C:C,MATCH(A2,A:A,0)).",
        },
      ]),
      slide("Approximate and exact matches", [
        {
          heading: "Exact match",
          explanation: "An exact match finds the same key value.",
          example: "Customer_ID 1042 must match Customer_ID 1042.",
        },
        {
          heading: "Approximate match",
          explanation:
            "An approximate match finds a nearby value based on the function's matching rules.",
          example:
            "Use a sorted commission-rate table to find a rate band.",
        },
        {
          heading: "Choose carefully",
          explanation:
            "Using the wrong match type can return incorrect records.",
          example: "Use exact matching for customer IDs.",
        },
      ]),
      slide("Handling lookup errors", [
        {
          heading: "IFERROR",
          explanation:
            "IFERROR returns an alternative result when a formula produces an error.",
          example: '=IFERROR(XLOOKUP(A2,A:A,C:C),"Check ID").',
        },
        {
          heading: "Investigate missing IDs",
          explanation:
            "A missing match may indicate a missing customer, a typo or an inconsistent ID format.",
          example:
            "Compare the unmatched ID against the original customer file.",
        },
        {
          heading: "Keep an unmatched list",
          explanation:
            "Do not silently ignore unmatched records. Record them for investigation.",
          example: "Create a list of orders with no matching customer.",
        },
      ]),
    ],
    practice: [
      "Identify the common key in the Customers and Orders tables.",
      "Use VLOOKUP to return a customer's city.",
      "Use XLOOKUP to return a customer's segment.",
      "Compare exact and approximate matching.",
      "Use IFERROR to display a clear message for missing IDs.",
    ],
    reflection:
      "Why is a unique ID usually safer than a customer name? What should an analyst do when a lookup returns no match?",
  },

  9: {
    title: "Pivot Tables",
    introduction:
      "The Zenvo Mart manager wants revenue by region and month, the top products and average order value. A pivot table can summarise thousands of rows quickly.",
    slides: [
      slide("What is a pivot table?", [
        {
          heading: "Summarise large datasets",
          explanation:
            "A pivot table groups and summarises data without manually writing many formulas.",
          example: "Summarise 5,000 orders by region.",
        },
        {
          heading: "Explore different views",
          explanation:
            "You can rearrange fields to answer different questions.",
          example:
            "Switch from revenue by region to revenue by product.",
        },
        {
          heading: "Start with clean data",
          explanation:
            "A pivot table works best with clear headers and consistent records.",
          example:
            "Make sure every order has a date and revenue value.",
        },
      ]),
      slide("Rows and columns", [
        {
          heading: "Rows area",
          explanation:
            "Fields in Rows create the groups listed vertically.",
          example: "Place Region in Rows to list regions.",
        },
        {
          heading: "Columns area",
          explanation:
            "Fields in Columns create groups across the top.",
          example: "Place Month in Columns to compare months.",
        },
        {
          heading: "Cross-tabulation",
          explanation:
            "Rows and Columns together create a summary grid.",
          example: "Compare each region's revenue across months.",
        },
      ]),
      slide("Values and aggregation", [
        {
          heading: "Values area",
          explanation:
            "Values contains the numbers or measures being summarised.",
          example: "Place Revenue in Values.",
        },
        {
          heading: "Sum and count",
          explanation:
            "A pivot table can sum values or count records.",
          example: "Sum Revenue to calculate total sales.",
        },
        {
          heading: "Average",
          explanation:
            "Average summarises the typical numeric value in a group.",
          example:
            "Average Order Value can be calculated using average order revenue when each row is one order.",
        },
      ]),
      slide("Filters and date grouping", [
        {
          heading: "Filters area",
          explanation:
            "Filters limit the records included in the pivot table.",
          example: "Show only one sales region.",
        },
        {
          heading: "Group dates",
          explanation:
            "Date fields can often be grouped into months, quarters or years.",
          example: "Group daily orders by month.",
        },
        {
          heading: "Check date quality",
          explanation:
            "Text that looks like a date may not group correctly.",
          example:
            "Convert text dates into real date values before building the pivot.",
        },
      ]),
      slide("Slicers and pivot charts", [
        {
          heading: "Slicers",
          explanation:
            "Slicers provide clickable filters for pivot tables.",
          example: "Select a region using a slicer.",
        },
        {
          heading: "Pivot charts",
          explanation:
            "Pivot charts visualise pivot table summaries and can respond to connected filters.",
          example: "Show revenue by region in a column chart.",
        },
        {
          heading: "Interactive reporting",
          explanation:
            "Slicers make reports easier for managers to explore.",
          example: "A manager can switch between customer segments.",
        },
      ]),
      slide("Refresh and interpret", [
        {
          heading: "Refresh",
          explanation:
            "Refresh a pivot table when its source data changes.",
          example: "Refresh after adding new orders.",
        },
        {
          heading: "Check the source range",
          explanation:
            "Make sure new records are included in the pivot table's source.",
          example: "Use an expanding table as the source.",
        },
        {
          heading: "Explain the result",
          explanation:
            "A pivot table is a summary, not the final business insight.",
          example:
            "Explain which region grew and what action the manager should consider.",
        },
      ]),
    ],
    practice: [
      "Create a pivot table from a sales dataset.",
      "Place Region in Rows and Month in Columns.",
      "Place Revenue in Values and summarise it using Sum.",
      "Create a top-five product summary.",
      "Add two slicers and a pivot chart.",
    ],
    reflection:
      "Which pivot table layout answered your question best? Why should you refresh a pivot table after adding new records?",
  },

  10: {
    title: "Data Cleaning I",
    introduction:
      "Zenvo Mart's orders contain duplicate IDs, blank fields and inconsistent text. Before reporting results, an analyst must check and improve data quality.",
    slides: [
      slide("Why data cleaning matters", [
        {
          heading: "Data quality",
          explanation:
            "Data quality describes whether data is suitable, accurate and reliable for its intended use.",
          example: "An incorrect order date can distort monthly sales.",
        },
        {
          heading: "Garbage in, garbage out",
          explanation:
            "Poor input data can produce misleading summaries and business decisions.",
          example: "Duplicate orders can overstate revenue.",
        },
        {
          heading: "Preserve the original",
          explanation: "Keep an unchanged copy of raw data before cleaning.",
          example:
            "Create a Raw Data sheet and a separate Cleaned Data sheet.",
        },
      ]),
      slide("Dimensions of data quality", [
        {
          heading: "Accuracy",
          explanation:
            "Values should correctly represent the real-world information.",
          example:
            "An order amount should match the actual transaction.",
        },
        {
          heading: "Completeness and consistency",
          explanation:
            "Required information should be present and values should follow consistent formats.",
          example: "Every valid order should have an Order_ID.",
        },
        {
          heading: "Validity and uniqueness",
          explanation:
            "Values should follow expected rules, and records that must be unique should not be duplicated.",
          example:
            "A date should be a valid date and an Order_ID should not be repeated unexpectedly.",
        },
      ]),
      slide("Finding duplicates", [
        {
          heading: "What is a duplicate?",
          explanation:
            "A duplicate is a repeated record or value that should not occur more than once for the chosen key.",
          example: "The same Order_ID appears twice.",
        },
        {
          heading: "Identify before removing",
          explanation:
            "Check whether repeated records are genuine duplicates or valid repeated events.",
          example:
            "Two orders from the same customer may both be valid.",
        },
        {
          heading: "Document the action",
          explanation:
            "Record what was checked and what was removed or retained.",
          example:
            "Note the number of duplicate Order_ID records investigated.",
        },
      ]),
      slide("Cleaning text", [
        {
          heading: "TRIM",
          explanation:
            "TRIM removes extra spaces around text and reduces repeated spaces between words.",
          example: "=TRIM(A2).",
        },
        {
          heading: "CLEAN",
          explanation:
            "CLEAN removes many non-printing characters from text.",
          example: "=CLEAN(A2).",
        },
        {
          heading: "Consistent labels",
          explanation:
            "Standardise category names so the same category is not split into different groups.",
          example:
            "Use one standard value for North rather than North, NORTH and N.",
        },
      ]),
      slide("Blanks and Find and Replace", [
        {
          heading: "Identify blanks",
          explanation:
            "Find empty values in important fields and determine whether they can be recovered.",
          example: "Check blank Customer_ID values.",
        },
        {
          heading: "Do not guess missing data",
          explanation:
            "Never invent missing values. Use a documented rule or mark the value as unknown.",
          example:
            "Ask the source team to confirm a missing order date.",
        },
        {
          heading: "Find and Replace",
          explanation:
            "Find and Replace can correct known inconsistent text values.",
          example:
            "Replace a known spelling variation with the approved category name.",
        },
      ]),
      slide("A safe cleaning workflow", [
        {
          heading: "Profile the raw data",
          explanation:
            "Inspect row counts, blanks, duplicates, formats and unusual values before making changes.",
          example: "Record the original number of rows.",
        },
        {
          heading: "Clean and document",
          explanation:
            "Apply controlled changes and record each cleaning action.",
          example:
            "Document trimming spaces and correcting category labels.",
        },
        {
          heading: "Validate the result",
          explanation:
            "Compare the cleaned dataset with the raw data and confirm that important records were not lost.",
          example: "Check row counts and verify key totals.",
        },
      ]),
    ],
    practice: [
      "Make a protected copy of the original dataset.",
      "Identify repeated Order_ID values.",
      "Use TRIM to remove extra spaces.",
      "Use CLEAN to remove non-printing characters where needed.",
      "Find blanks and standardise known category variations.",
    ],
    reflection:
      "Why should raw data be preserved? Which cleaning action could change the meaning of a record if it is applied carelessly?",
  },
};
