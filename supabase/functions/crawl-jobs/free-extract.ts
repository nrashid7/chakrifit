// deno-lint-ignore-file no-explicit-any
type CircularContext = {
  jobTitle?: string | null;
  organization?: string | null;
  advertisementNo?: string | null;
  vacancy?: string | null;
  deadline?: string | null;
};

const bnDigits: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

const months: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function digits(value: string) {
  return value.replace(/[০-৯]/g, (digit) => bnDigits[digit] ?? digit);
}

function clean(value: string) {
  return digits(value)
    .replace(/^[\s>#*•●▪◦-]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function linesOf(text: string) {
  return digits(text).split(/\r?\n/).map(clean).filter(Boolean);
}

function normalizeTitle(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function parseDate(value: string): string | null {
  const text = digits(value);
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }
  const dmy = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/.exec(text);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  const dMonthY = /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]+)[\s,-]+(\d{4})\b/i.exec(text);
  if (dMonthY) {
    const month = months[dMonthY[2].toLowerCase()];
    if (month)
      return `${dMonthY[3]}-${String(month).padStart(2, "0")}-${dMonthY[1].padStart(2, "0")}`;
  }
  const monthDY = /\b([A-Za-z]+)[\s-]+(\d{1,2})[\s,-]+(\d{4})\b/i.exec(text);
  if (monthDY) {
    const month = months[monthDY[1].toLowerCase()];
    if (month)
      return `${monthDY[3]}-${String(month).padStart(2, "0")}-${monthDY[2].padStart(2, "0")}`;
  }
  return null;
}

function unique(values: string[]) {
  return Array.from(new Map(values.map((value) => [value.toLowerCase(), value])).values());
}

function degrees(text: string) {
  const patterns: Array<[string, RegExp]> = [
    ["PhD", /\b(?:ph\.?d|doctorate|doctoral)\b|ডক্টরেট/i],
    ["Master", /\b(?:master(?:'s)?|m\.?sc|m\.?a|mba|m\.?com|m\.?s\.?)\b|স্নাতকোত্তর|মাস্টার্স/i],
    ["Bachelor", /\b(?:bachelor(?:'s)?|b\.?sc|b\.?a|bba|b\.?com|b\.?eng)\b|স্নাতক(?!োত্তর)/i],
    ["Diploma", /\b(?:diploma|associate degree)\b|ডিপ্লোমা/i],
    ["HSC", /\b(?:hsc|higher secondary|intermediate)\b|উচ্চমাধ্যমিক/i],
    ["SSC", /\b(?:ssc|secondary school certificate|secondary)\b|দাখিল/i],
  ];
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
}

function subjects(text: string) {
  const values: string[] = [];
  for (const line of linesOf(text)) {
    const labelled = /(?:subject(?:s)?|discipline|major|বিষয়(?:সমূহ)?)\s*[:\-–]\s*(.{2,150})/i.exec(
      line,
    );
    if (labelled) {
      values.push(...labelled[1].split(/[,;|]/).map((value) => value.trim()));
    }
    const inSubject =
      /\b(?:b\.?sc|bachelor|master|m\.?sc|b\.?a|m\.?a|bba|mba|diploma)\.?[^,|.]{0,35}?\bin\s+([A-Za-z][A-Za-z&/\s-]{2,70})/i.exec(
        line,
      );
    if (inSubject) values.push(inSubject[1].trim());
  }
  return unique(values.filter((value) => value.length >= 2 && value.length <= 120)).slice(0, 20);
}

function ageLimits(text: string) {
  let min: number | null = null;
  let max: number | null = null;
  for (const line of linesOf(text).filter((line) => /\bage\b|বয়স/i.test(line))) {
    const range = /(\d{2})\s*(?:to|[-–—]|and|থেকে)\s*(\d{2})/.exec(line);
    if (range) {
      min ??= Number(range[1]);
      max ??= Number(range[2]);
    }
    const maxMatch =
      /(?:maximum|max\.?|not exceed|up to|within|সর্বোচ্চ|সর্বাধিক)[^0-9]{0,30}(\d{2})/i.exec(line);
    if (maxMatch) max ??= Number(maxMatch[1]);
    const minMatch = /(?:minimum|min\.?|at least|ন্যূনতম)[^0-9]{0,30}(\d{2})/i.exec(line);
    if (minMatch) min ??= Number(minMatch[1]);
  }
  return {
    min: min != null && min >= 14 && min <= 80 ? min : null,
    max: max != null && max >= 14 && max <= 80 ? max : null,
  };
}

function experienceYears(text: string) {
  for (const line of linesOf(text).filter((line) => /experience|অভিজ্ঞতা/i.test(line))) {
    if (/\b(?:no|zero|not required)\s+(?:prior\s+)?experience\b/i.test(line)) return 0;
    const match =
      /(?:minimum|min\.?|at least|experience(?: of)?|অভিজ্ঞতা)[^0-9]{0,30}(\d{1,2})\s*\+?\s*(?:years?|বছর)/i.exec(
        line,
      );
    if (match) {
      const years = Number(match[1]);
      if (years <= 40) return years;
    }
  }
  return null;
}

function listAfter(text: string, pattern: RegExp, maxItems: number) {
  const values: string[] = [];
  for (const line of linesOf(text).filter((item) => pattern.test(item))) {
    const match = pattern.exec(line);
    const rest = match ? line.slice(match.index + match[0].length) : line;
    values.push(
      ...rest
        .split(/[,;|]/)
        .map((value) => value.replace(/^[\s:–—-]+|[\s.]+$/g, "").trim())
        .filter((value) => value.length >= 2 && value.length <= 140),
    );
  }
  return unique(values).slice(0, maxItems);
}

export function extractCircularWithRules(text: string, context: CircularContext, source: string) {
  const normalized = digits(text);
  const lines = linesOf(text);
  const degreeList = degrees(normalized);
  const subjectList = subjects(text);
  const age = ageLimits(normalized);
  const experience = experienceYears(normalized);
  const gradeMatch = /\bgrade\s*[-:]?\s*(\d{1,2})\b/i.exec(normalized);
  const grade = gradeMatch ? `Grade-${gradeMatch[1]}` : null;
  const firstLine = (pattern: RegExp) => lines.find((line) => pattern.test(line)) ?? null;
  const fee = firstLine(/application fee|ফি/i);
  const salary = firstLine(/pay scale|salary|বেতন/i);
  const quota = firstLine(/quota|কোটা/i);
  const district = firstLine(/district|জেলা/i);
  const gender = firstLine(/gender|নারী|পুরুষ/i);
  const relaxation = firstLine(/age relaxation|বয়স.{0,20}শিথিল/i);
  const selection = firstLine(/selection process|written (?:test|exam)|viva|মৌখিক|লিখিত/i);
  const deadline = firstLine(/application deadline|last date|closing date|আবেদনের শেষ/i);
  const start = firstLine(/application (?:start|opens)|apply from|আবেদন শুরু/i);
  const vacancy = firstLine(/vacancy|number of posts?|পদসংখ্যা/i);
  const urlMatch = /https?:\/\/[^\s)\]>"']+/i.exec(normalized);
  const url = urlMatch && !/\.pdf(?:$|[?#])|\/media\//i.test(urlMatch[0]) ? urlMatch[0] : null;
  const titleConfirmed =
    !!context.jobTitle && normalizeTitle(normalized).includes(normalizeTitle(context.jobTitle));
  const hasKey =
    degreeList.length > 0 ||
    subjectList.length > 0 ||
    age.min != null ||
    age.max != null ||
    experience != null;
  const deadlineDate =
    (deadline ? parseDate(deadline) : null) ??
    /^\d{4}-\d{2}-\d{2}/.exec(context.deadline ?? "")?.[0] ??
    null;
  const parsed: Record<string, unknown> = {
    matched_post_title: titleConfirmed ? context.jobTitle : null,
    post_match_confidence: titleConfirmed ? (hasKey ? 0.82 : 0.7) : hasKey ? 0.45 : 0.25,
    required_degrees: degreeList,
    required_subjects: subjectList,
    minimum_gpa_or_class: null,
    education_notes: null,
    min_experience_years: experience,
    experience_notes: null,
    preferred_skills: [],
    salary_scale: salary?.slice(0, 400) ?? grade,
    grade,
    quota_info: quota?.slice(0, 500) ?? null,
    district_restrictions: district?.slice(0, 500) ?? null,
    gender_restrictions: gender?.slice(0, 400) ?? null,
    min_age: age.min,
    max_age: age.max,
    age_cutoff_date: null,
    age_relaxation: relaxation?.slice(0, 500) ?? null,
    vacancy: context.vacancy ?? vacancy?.slice(0, 120) ?? null,
    application_fee: fee?.slice(0, 400) ?? null,
    application_start: start ? parseDate(start) : null,
    application_deadline: deadlineDate,
    application_url: url,
    selection_process: selection?.slice(0, 800) ?? null,
    documents_required: listAfter(
      normalized,
      /(?:documents? required|required documents?|প্রয়োজনীয় কাগজপত্র)/i,
      12,
    ),
    special_conditions: listAfter(normalized, /(?:special conditions?|বিশেষ শর্ত)/i, 8),
    confidence_score: null,
    parse_notes:
      "Extracted with ChakriFit's free built-in rules. Verify every field against the official circular.",
    ocr_text_excerpt: text.slice(0, 1000),
    extraction_provider: "rules",
    text_source: source,
    extraction_audit: {
      provider: "rules",
      model: "chakrifit-rules-v1",
      model_release: "1",
      request_id: null,
      models_request_id: null,
      usage: null,
    },
  };
  const populated = Object.values(parsed).filter(
    (value) => value != null && (!Array.isArray(value) || value.length),
  ).length;
  parsed.confidence_score = Math.min(0.85, 0.25 + populated * 0.04);
  return parsed;
}

export async function extractPdfWithFirecrawlAndRules(
  pdfUrl: string,
  context: CircularContext,
  timeoutMs = 120_000,
) {
  const key = Deno.env.get("FIRECRAWL_API_KEY")?.trim();
  if (!key) return null;
  const maxPages = Math.min(30, Math.max(1, Number(Deno.env.get("FIRECRAWL_MAX_PDF_PAGES")) || 8));
  const boundedTimeoutMs = Math.min(120_000, Math.max(10_000, timeoutMs));
  const response = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      url: pdfUrl,
      formats: ["markdown"],
      parsers: [{ type: "pdf", maxPages }],
      onlyMainContent: false,
      maxAge: 604_800_000,
    }),
    signal: AbortSignal.timeout(boundedTimeoutMs),
  });
  const text = await response.text();
  let body: Record<string, any> = {};
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`Firecrawl returned HTTP ${response.status} with an unreadable body`);
  }
  if (!response.ok || body?.success !== true) {
    const code = body?.error ?? body?.code ?? `HTTP ${response.status}`;
    throw new Error(`Firecrawl PDF parsing failed (${response.status} ${String(code)})`);
  }
  const markdown = body?.data?.markdown;
  if (typeof markdown !== "string" || markdown.trim().length < 300) {
    throw new Error("Firecrawl returned too little text from the circular PDF");
  }
  return extractCircularWithRules(markdown, context, "firecrawl");
}
