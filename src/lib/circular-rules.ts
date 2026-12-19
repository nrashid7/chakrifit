import { requirementsStatus, type ParsedPdfRequirements } from "./circular-requirements.ts";
import { parseDateFromText } from "./resume-rules.ts";

export type CircularRuleContext = {
  jobTitle?: string | null;
  organization?: string | null;
  advertisementNo?: string | null;
  vacancy?: string | null;
  deadline?: string | null;
};

const BENGALI_DIGITS: Record<string, string> = {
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

function normalizeDigits(value: string): string {
  return value.replace(/[০-৯]/g, (digit) => BENGALI_DIGITS[digit] ?? digit);
}

function clean(value: string): string {
  return normalizeDigits(value)
    .replace(/^[\s>#*•●▪◦-]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function linesOf(text: string): string[] {
  return normalizeDigits(text).split(/\r?\n/).map(clean).filter(Boolean);
}

function trimValue(value: string, max = 500): string | null {
  const output = clean(value)
    .replace(/^[:|\-–—\s]+|[:|\-–—\s]+$/g, "")
    .slice(0, max);
  return output.length >= 2 ? output : null;
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function unique(values: string[]): string[] {
  const map = new Map<string, string>();
  for (const value of values) {
    const cleanValue = trimValue(value);
    if (cleanValue) map.set(cleanValue.toLowerCase(), cleanValue);
  }
  return Array.from(map.values());
}

function splitItems(value: string): string[] {
  return unique(
    value
      .split(/[,;|•●▪◦]|\s+(?:and|ও)\s+/i)
      .map((item) => item.replace(/\.$/, "").trim())
      .filter((item) => item.length >= 2 && item.length <= 140),
  );
}

function closestLine(lines: string[], pattern: RegExp): string | null {
  return lines.find((line) => pattern.test(line)) ?? null;
}

function extractDegrees(text: string): string[] {
  const normalized = normalizeDigits(text);
  const patterns: Array<{ label: string; pattern: RegExp }> = [
    { label: "PhD", pattern: /\b(?:ph\.?d|doctorate|doctoral)\b|ডক্টরেট/i },
    {
      label: "Master",
      pattern: /\b(?:master(?:'s)?|m\.?sc|m\.?a|mba|m\.?com|m\.?s\.?)\b|স্নাতকোত্তর|মাস্টার্স/i,
    },
    {
      label: "Bachelor",
      pattern: /\b(?:bachelor(?:'s)?|b\.?sc|b\.?a|bba|b\.?com|b\.?eng)\b|স্নাতক(?!োত্তর)/i,
    },
    { label: "Diploma", pattern: /\b(?:diploma|associate degree)\b|ডিপ্লোমা/i },
    {
      label: "HSC",
      pattern: /\b(?:hsc|higher secondary|intermediate)\b|উচ্চমাধ্যমিক/i,
    },
    {
      label: "SSC",
      pattern: /\b(?:ssc|secondary school certificate|secondary)\b|দাখিল/i,
    },
  ];
  return patterns.filter(({ pattern }) => pattern.test(normalized)).map(({ label }) => label);
}

function extractSubjects(text: string): string[] {
  const lines = linesOf(text);
  const subjects: string[] = [];
  for (const line of lines) {
    const labelled = /(?:subject(?:s)?|discipline|major|বিষয়(?:সমূহ)?)\s*[:\-–]\s*(.{2,180})/i.exec(
      line,
    );
    if (labelled) {
      subjects.push(...splitItems(labelled[1]));
      continue;
    }
    const inSubject =
      /\b(?:b\.?sc|bachelor(?:'s)?|master(?:'s)?|m\.?sc|b\.?a|m\.?a|bba|b\.?com|mba|diploma)\.?[^,|.\n]{0,40}?\bin\s+([A-Za-z][A-Za-z&/\s-]{2,80})/i.exec(
        line,
      );
    if (inSubject) {
      const value = inSubject[1]
        .replace(/\b(?:from|at|under)\b.*$/i, "")
        .replace(/\b(?:19|20)\d{2}\b.*$/, "")
        .trim();
      if (value && !/^(?:any|relevant|equivalent)\b/i.test(value)) subjects.push(value);
    }
  }
  return unique(subjects).slice(0, 20);
}

function extractAge(text: string): { min: number | null; max: number | null } {
  const lines = linesOf(text).filter((line) => /\bage\b|বয়স/i.test(line));
  let min: number | null = null;
  let max: number | null = null;

  for (const line of lines) {
    const range = /(\d{2})\s*(?:to|[-–—]|and|থেকে)\s*(\d{2})\s*(?:years?|বছর)?/i.exec(line);
    if (range) {
      const first = Number(range[1]);
      const second = Number(range[2]);
      if (first >= 14 && second <= 80 && first <= second) {
        min ??= first;
        max ??= second;
      }
    }
    const maximum =
      /(?:maximum|max\.?|not exceed|up to|within|সর্বোচ্চ|সর্বাধিক)[^0-9]{0,30}(\d{2})/i.exec(line);
    if (maximum) {
      const value = Number(maximum[1]);
      if (value >= 14 && value <= 80) max ??= value;
    }
    const minimum = /(?:minimum|min\.?|at least|ন্যূনতম)[^0-9]{0,30}(\d{2})/i.exec(line);
    if (minimum) {
      const value = Number(minimum[1]);
      if (value >= 14 && value <= 80) min ??= value;
    }
  }
  return { min, max };
}

function extractExperienceYears(text: string): { years: number | null; note: string | null } {
  const lines = linesOf(text).filter((line) => /experience|অভিজ্ঞতা/i.test(line));
  let years: number | null = null;
  let note: string | null = null;
  for (const line of lines) {
    if (
      /\b(?:no|zero|not required)\s+(?:prior\s+)?experience\b|অভিজ্ঞতা\s+প্রয়োজন\s+নেই/i.test(line)
    ) {
      years ??= 0;
      note ??= line.slice(0, 500);
      continue;
    }
    const match =
      /(?:minimum|min\.?|at least|experience(?: of)?|অভিজ্ঞতা)[^0-9০-৯]{0,35}(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|বছর)/i.exec(
        line,
      ) ??
      /(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|বছর)[^.\n]{0,40}(?:experience|অভিজ্ঞতা)/i.exec(line);
    if (match) {
      const value = Number(match[1]);
      if (value >= 0 && value <= 40) {
        years ??= value;
        note ??= line.slice(0, 500);
      }
    }
  }
  return { years, note };
}

function extractPreferredSkills(text: string): string[] {
  const lines = linesOf(text).filter((line) =>
    /knowledge of|experience in|proficiency in|proficient in|skills?|দক্ষতা/i.test(line),
  );
  const values: string[] = [];
  for (const line of lines) {
    const match =
      /(?:knowledge of|experience in|proficiency in|proficient in|skills?|দক্ষতা)\s*[:\-–]?\s*(.{2,180})/i.exec(
        line,
      );
    if (!match) continue;
    const items = splitItems(match[1].replace(/\b(?:required|preferred|is|are)\b/gi, "").trim());
    if (items.length) values.push(...items.slice(0, 6));
  }
  return unique(values)
    .filter((item) => !/^(?:required|preferred|good|strong)$/i.test(item))
    .slice(0, 20);
}

function extractDocumentList(text: string, headingPattern: RegExp, maxItems: number): string[] {
  const lines = linesOf(text);
  const values: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = headingPattern.exec(lines[i]);
    if (!match) continue;
    const afterHeading = lines[i].slice(match.index + match[0].length).replace(/^\s*[:\-–]\s*/, "");
    if (afterHeading) values.push(...splitItems(afterHeading));
    for (let j = i + 1; j < Math.min(lines.length, i + 8); j++) {
      if (
        /^(?:application|selection|special|important|note|conditions?|instructions?)\b/i.test(
          lines[j],
        )
      ) {
        break;
      }
      if (/^[•●▪◦*-]/.test(lines[j]) || /[;,]$/.test(lines[j])) {
        values.push(...splitItems(lines[j]));
      } else if (values.length === 0) {
        values.push(...splitItems(lines[j]));
      } else {
        break;
      }
    }
  }
  return unique(values).slice(0, maxItems);
}

function normalizeIsoDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
  return match?.[1] ?? parseDateFromText(value);
}

export function extractCircularRequirementsDeterministically(
  text: string,
  context: CircularRuleContext,
): ParsedPdfRequirements {
  const normalizedText = normalizeDigits(text);
  const lines = linesOf(text);
  const degrees = extractDegrees(normalizedText);
  const subjects = extractSubjects(text);
  const age = extractAge(normalizedText);
  const experience = extractExperienceYears(normalizedText);
  const skills = extractPreferredSkills(normalizedText);
  const gradeMatch = /\bgrade\s*[-:]?\s*(\d{1,2})\b|গ্রেড\s*[-:]?\s*(\d{1,2})/i.exec(normalizedText);
  const grade = gradeMatch ? `Grade-${gradeMatch[1] ?? gradeMatch[2]}` : null;
  const salaryLine = closestLine(lines, /pay scale|salary|বেতন/i);
  const feeLine = closestLine(lines, /application fee|ফি/i);
  const quotaLine = closestLine(lines, /quota|কোটা/i);
  const districtLine = closestLine(lines, /district|জেলা/i);
  const genderLine = closestLine(lines, /gender|নারী|পুরুষ/i);
  const relaxationLine = closestLine(lines, /age relaxation|বয়স.{0,20}শিথিল/i);
  const cutoffLine = closestLine(lines, /age.*(?:as on|cutoff|date)|বয়স.{0,20}তারিখ/i);
  const selectionLine = closestLine(
    lines,
    /selection process|written (?:test|exam)|viva|মৌখিক|লিখিত/i,
  );
  const deadlineLine = closestLine(
    lines,
    /application deadline|last date|closing date|আবেদনের শেষ/i,
  );
  const startLine = closestLine(lines, /application (?:start|opens)|apply from|আবেদন শুরু/i);
  const vacancyLine = closestLine(lines, /vacancy|number of posts?|পদসংখ্যা/i);
  const educationNotesLine = closestLine(
    lines,
    /equivalent|recognized|recognised|minimum gpa|second class|second division/i,
  );
  const urlMatch = /https?:\/\/[^\s)\]>"']+/i.exec(normalizedText);
  const applicationUrl =
    urlMatch && !/\.pdf(?:$|[?#])|\/media\//i.test(urlMatch[0]) ? urlMatch[0] : null;
  const documentsRequired = extractDocumentList(
    normalizedText,
    /(?:documents? required|required documents?|submit(?:ted)? documents?|প্রয়োজনীয় কাগজপত্র)/i,
    12,
  );
  const specialConditions = extractDocumentList(
    normalizedText,
    /(?:special conditions?|important instructions?|বিশেষ শর্ত)/i,
    8,
  );

  const normalizedTarget = normalizeTitle(context.jobTitle ?? "");
  const normalizedDocument = normalizeTitle(normalizedText);
  const titleConfirmed = !!normalizedTarget && normalizedDocument.includes(normalizedTarget);
  const hasKeyRequirements =
    degrees.length > 0 ||
    subjects.length > 0 ||
    age.min != null ||
    age.max != null ||
    experience.years != null ||
    skills.length > 0;

  const parsed: ParsedPdfRequirements = {
    matched_post_title: titleConfirmed ? (context.jobTitle ?? null) : null,
    post_match_confidence: titleConfirmed
      ? hasKeyRequirements
        ? 0.82
        : 0.7
      : hasKeyRequirements
        ? 0.45
        : 0.25,
    required_degrees: degrees,
    required_subjects: subjects,
    minimum_gpa_or_class: educationNotesLine?.slice(0, 240) ?? null,
    education_notes: educationNotesLine?.slice(0, 1000) ?? null,
    min_experience_years: experience.years,
    experience_notes: experience.note,
    preferred_skills: skills,
    salary_scale: salaryLine?.slice(0, 400) ?? grade,
    grade,
    quota_info: quotaLine?.slice(0, 500) ?? null,
    district_restrictions: districtLine?.slice(0, 500) ?? null,
    gender_restrictions: genderLine?.slice(0, 400) ?? null,
    min_age: age.min,
    max_age: age.max,
    age_cutoff_date: cutoffLine?.slice(0, 400) ?? null,
    age_relaxation: relaxationLine?.slice(0, 500) ?? null,
    vacancy: context.vacancy ?? vacancyLine?.slice(0, 120) ?? null,
    application_fee: feeLine?.slice(0, 400) ?? null,
    application_start: startLine ? parseDateFromText(startLine) : null,
    application_deadline:
      (deadlineLine ? parseDateFromText(deadlineLine) : null) ?? normalizeIsoDate(context.deadline),
    application_url: applicationUrl,
    selection_process: selectionLine?.slice(0, 800) ?? null,
    documents_required: documentsRequired,
    special_conditions: specialConditions,
    confidence_score: null,
    requirements_status: null,
    parse_notes:
      "Extracted with ChakriFit's free built-in rules. Verify every field against the official circular.",
    ocr_text_excerpt: text.slice(0, 1000) || null,
    extraction_provider: "rules",
    extraction_audit: {
      provider: "rules",
      model: "chakrifit-rules-v1",
      model_release: "1",
      request_id: null,
      models_request_id: null,
      usage: null,
    },
  };

  const populated = [
    parsed.matched_post_title,
    parsed.required_degrees.length ? parsed.required_degrees : null,
    parsed.required_subjects.length ? parsed.required_subjects : null,
    parsed.min_age,
    parsed.max_age,
    parsed.min_experience_years,
    parsed.preferred_skills.length ? parsed.preferred_skills : null,
    parsed.salary_scale,
    parsed.grade,
    parsed.quota_info,
    parsed.application_fee,
    parsed.application_start,
    parsed.application_deadline,
    parsed.application_url,
    parsed.selection_process,
    parsed.documents_required.length ? parsed.documents_required : null,
    parsed.special_conditions.length ? parsed.special_conditions : null,
  ].filter((value) => value != null).length;
  parsed.confidence_score = Number(Math.min(0.85, 0.25 + populated * 0.04).toFixed(2));
  parsed.requirements_status = requirementsStatus(parsed);

  if (!titleConfirmed) {
    parsed.parse_notes =
      "The exact target post title was not found in the extracted circular text. Verify the official circular. " +
      parsed.parse_notes;
  } else if (!hasKeyRequirements) {
    parsed.parse_notes =
      "Supporting details were found, but core education, age, or experience requirements were not detected. " +
      parsed.parse_notes;
  }

  return parsed;
}
