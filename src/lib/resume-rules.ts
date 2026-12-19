import { calculateAgeFromDob } from "./landmark.ts";
import { ResumeSchema, type ParsedResumeData } from "./resume.schemas.ts";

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

const MONTHS: Record<string, number> = {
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

const SECTION_HEADING =
  /^(?:career summary|professional summary|summary|objective|profile|skills?|technical skills?|core skills?|key skills?|competencies|education(?:al)?(?: qualification| background)?|academic background|experience|work experience|professional experience|employment(?: history)?|projects?|certifications?|awards?|references?|personal (?:details|information)|languages?|দক্ষতা|শিক্ষা|অভিজ্ঞতা|তথ্য)\s*:?\s*$/i;

const DEGREE_PATTERNS: Array<{ canonical: string; pattern: RegExp }> = [
  { canonical: "PhD", pattern: /\b(?:ph\.?d|doctorate|doctoral)\b|ডক্টরেট/i },
  {
    canonical: "Master",
    pattern: /\b(?:master(?:'s)?|m\.?sc|m\.?a|mba|m\.?com|m\.?s\.?)\b|স্নাতকোত্তর/i,
  },
  {
    canonical: "Bachelor",
    pattern: /\b(?:bachelor(?:'s)?|b\.?sc|b\.?a|bba|b\.?com|b\.?eng)\b|স্নাতক/i,
  },
  { canonical: "Diploma", pattern: /\b(?:diploma|associate degree)\b|ডিপ্লোমা/i },
  { canonical: "HSC", pattern: /\b(?:hsc|higher secondary|intermediate)\b|উচ্চমাধ্যমিক/i },
  { canonical: "SSC", pattern: /\b(?:ssc|secondary school certificate|secondary)\b|দাখিল/i },
];

const ROLE_WORDS =
  /\b(?:engineer|officer|manager|assistant|teacher|lecturer|developer|programmer|analyst|accountant|auditor|intern|executive|specialist|coordinator|clerk|operator|designer|supervisor|consultant|administrator|secretary|technician|inspector|researcher|trainer|agent|representative)\b/i;

const KNOWN_SKILLS = [
  "Microsoft Office",
  "MS Office",
  "Excel",
  "Word",
  "PowerPoint",
  "SQL",
  "Python",
  "Java",
  "JavaScript",
  "TypeScript",
  "React",
  "Node.js",
  "HTML",
  "CSS",
  "AutoCAD",
  "Tally",
  "QuickBooks",
  "Accounting",
  "Bookkeeping",
  "Data Analysis",
  "Project Management",
  "Customer Service",
  "English",
  "Bangla",
  "Bengali",
];

function normalizeDigits(value: string): string {
  return value.replace(/[০-৯]/g, (digit) => BENGALI_DIGITS[digit] ?? digit);
}

function cleanLine(value: string): string {
  return normalizeDigits(value)
    .replace(/^[\s•●▪◦*-]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDateParts(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseDateFromText(value: string): string | null {
  const text = normalizeDigits(value).trim();
  const iso = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text);
  if (iso) return normalizeDateParts(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const dmy = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/.exec(text);
  if (dmy) return normalizeDateParts(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));

  const dayMonthYear = /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]+)[\s,-]+(\d{4})\b/i.exec(text);
  if (dayMonthYear) {
    const month = MONTHS[dayMonthYear[2].toLowerCase()];
    if (month) {
      return normalizeDateParts(Number(dayMonthYear[3]), month, Number(dayMonthYear[1]));
    }
  }

  const monthDayYear = /\b([A-Za-z]+)[\s-]+(\d{1,2})(?:st|nd|rd|th)?[\s,-]+(\d{4})\b/i.exec(text);
  if (monthDayYear) {
    const month = MONTHS[monthDayYear[1].toLowerCase()];
    if (month) {
      return normalizeDateParts(Number(monthDayYear[3]), month, Number(monthDayYear[2]));
    }
  }
  return null;
}

function isLikelySectionHeading(line: string): boolean {
  return line.length <= 70 && SECTION_HEADING.test(line);
}

function collectSectionLines(lines: string[], headingPattern: RegExp, maxLines = 24): string[] {
  const collected: string[] = [];
  let active = false;
  for (const line of lines) {
    if (headingPattern.test(line)) {
      active = true;
      continue;
    }
    if (active && isLikelySectionHeading(line)) break;
    if (active) {
      collected.push(line);
      if (collected.length >= maxLines) break;
    }
  }
  return collected;
}

function findName(lines: string[]): string | null {
  for (const raw of lines.slice(0, 16)) {
    const line = cleanLine(raw);
    const labelled = /^(?:name|full name|নাম)\s*[-:]\s*(.{2,80})$/i.exec(line);
    if (labelled) return labelled[1].trim();
    if (!line || isLikelySectionHeading(line)) continue;
    if (
      /@|https?:|linkedin|github|curriculum vitae|resume|email|phone|mobile|address|birth|dob|passport|national id/i.test(
        line,
      )
    ) {
      continue;
    }
    if (/\d{4,}/.test(line) || line.length > 70) continue;
    const words = line.split(/\s+/).filter(Boolean);
    const letterCount = (line.match(/[\p{L}]/gu) ?? []).length;
    if (letterCount >= 4 && words.length >= 2 && words.length <= 6) {
      return line;
    }
  }
  return null;
}

function findDob(lines: string[]): string | null {
  const labelled = lines.find((line) =>
    /(?:date of birth|dob|birth date|জন্ম তারিখ)/i.test(normalizeDigits(line)),
  );
  if (labelled) return parseDateFromText(labelled);
  return null;
}

function findLocation(lines: string[]): string | null {
  for (const raw of lines) {
    const line = cleanLine(raw);
    if (/university|college|institute|school/i.test(line)) continue;
    const labelled =
      /(?:present address|current address|location|address|বাসা|ঠিকানা|বর্তমান ঠিকানা)\s*[-:]\s*(.{2,100})/i.exec(
        line,
      );
    if (labelled) return labelled[1].split(/[|;,]/)[0].trim();
  }
  const city =
    /\b(Dhaka|Chattogram|Chittagong|Sylhet|Rajshahi|Khulna|Barishal|Barisal|Rangpur|Mymensingh|Cumilla|Comilla|Gazipur|Narayanganj|Bogura|Bogra|Jashore|Jessore|Cox's Bazar|Bangladesh)\b/i.exec(
      lines.join("\n"),
    );
  return city?.[1] ?? null;
}

function splitList(value: string): string[] {
  return value
    .split(/[,;|•●▪◦]|\s+-\s+|\s{2,}/)
    .map((item) => item.replace(/^[\s*-]+|[\s.]+$/g, "").trim())
    .filter((item) => item.length >= 2 && item.length <= 70);
}

function findSkills(lines: string[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = cleanLine(lines[i]);
    if (!/^(?:technical |core |key |professional )?skills?\s*:?|দক্ষতা\s*:?/i.test(line)) continue;
    const inline = line.includes(":") ? line.slice(line.indexOf(":") + 1) : "";
    if (inline) found.push(...splitList(inline));
    for (let j = i + 1; j < Math.min(lines.length, i + 9); j++) {
      const next = cleanLine(lines[j]);
      if (!next) continue;
      if (isLikelySectionHeading(next)) break;
      found.push(...splitList(next));
    }
    break;
  }

  const fullText = lines.join("\n");
  for (const skill of KNOWN_SKILLS) {
    if (
      new RegExp(`(?:^|\\W)${skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\W|$)`, "i").test(
        fullText,
      )
    ) {
      found.push(skill);
    }
  }

  const unique = new Map<string, string>();
  for (const item of found) {
    const key = item.toLowerCase();
    if (!unique.has(key)) unique.set(key, item);
  }
  return Array.from(unique.values()).slice(0, 40);
}

function extractSubject(line: string): string | null {
  const labelled = /(?:subject|major|discipline|বিষয়)\s*[-:]\s*([^|,;]{2,80})/i.exec(line);
  if (labelled) return labelled[1].trim();
  const inSubject =
    /\b(?:b\.?sc|bachelor(?:'s)?|master(?:'s)?|m\.?sc|b\.?a|m\.?a|bba|b\.?com|mba|diploma)\.?[^,|.\n]{0,35}?\bin\s+([A-Za-z][A-Za-z&/\s-]{2,65})/i.exec(
      line,
    );
  if (inSubject) {
    return inSubject[1]
      .replace(/\b(?:from|at|under)\b.*$/i, "")
      .replace(/\b(?:19|20)\d{2}\b.*$/, "")
      .trim();
  }
  return null;
}

function extractInstitution(line: string): string | null {
  const labelled = /(?:institution|university|college|school)\s*[-:]\s*([^|,;]{3,100})/i.exec(line);
  if (labelled) return labelled[1].trim();
  const after = /\b(?:from|at|under)\s+([A-Z][A-Za-z&.,' -]{3,90})/i.exec(line);
  if (after) return after[1].replace(/\s*(?:,|\|).*$/, "").trim();
  const organization =
    /\b((?:[A-Z][A-Za-z&.'-]*\s+){0,5}(?:University|College|Institute|Polytechnic|School)(?:\s+of\s+[A-Z][A-Za-z&.' -]*)?)\b/i.exec(
      line,
    );
  return organization?.[1]?.trim() ?? null;
}

function findEducation(lines: string[]): ParsedResumeData["education"] {
  const results: ParsedResumeData["education"] = [];
  const seen = new Set<string>();
  const section = collectSectionLines(
    lines,
    /^(?:education(?:al)?(?: qualification| background)?|academic background|শিক্ষা)\s*:?$/i,
  );
  const candidates = section.length ? section : lines;
  for (const raw of candidates) {
    const line = cleanLine(raw);
    if (!line || line.length > 240) continue;
    for (const { canonical, pattern } of DEGREE_PATTERNS) {
      if (!pattern.test(line)) continue;
      const subject = extractSubject(line);
      const institution = extractInstitution(line);
      const yearMatches = Array.from(line.matchAll(/\b(19|20)\d{2}\b/g))
        .map((match) => Number(match[0]))
        .filter((year) => year >= 1950 && year <= new Date().getFullYear() + 8);
      const graduationYear = yearMatches.length ? yearMatches[yearMatches.length - 1] : null;
      const key = `${canonical}|${subject ?? ""}|${institution ?? ""}|${graduationYear ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({
        degree: canonical,
        subject,
        institution,
        graduation_year: graduationYear,
      });
      break;
    }
    if (results.length >= 12) break;
  }
  return results;
}

function parseRangeYears(line: string): number | null {
  const normalized = normalizeDigits(line);
  if (/\b(?:no|zero)\s+(?:prior\s+)?experience(?:\s+required)?\b/i.test(normalized)) {
    return 0;
  }
  const explicit = /(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|বছর)/i.exec(normalized);
  const range =
    /\b((?:19|20)\d{2})\s*(?:[-–—]|to|until)\s*(?:(present|current|now)|((?:19|20)\d{2}))\b/i.exec(
      normalized,
    );
  if (range) {
    const start = Number(range[1]);
    const end = range[2] ? new Date().getFullYear() : Number(range[3]);
    if (end >= start && end - start <= 60) return Math.round((end - start) * 10) / 10;
  }
  if (explicit) {
    const years = Number(explicit[1]);
    return years >= 0 && years <= 60 ? Math.round(years * 10) / 10 : null;
  }
  return null;
}

function splitRoleAndCompany(line: string): { title: string | null; company: string | null } {
  const withoutDates = normalizeDigits(line)
    .replace(
      /\b((?:19|20)\d{2})\s*(?:[-–—]|to|until)\s*(?:(?:present|current|now)|(?:19|20)\d{2})\b.*$/i,
      "",
    )
    .replace(/[()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[\s,|–—-]+$/, "")
    .trim();
  if (!withoutDates) return { title: null, company: null };

  const atSplit = /^(.{2,100}?)\s+(?:at|@)\s+(.{2,100})$/i.exec(withoutDates);
  if (atSplit) return { title: atSplit[1].trim(), company: atSplit[2].trim() };
  const parts = withoutDates
    .split(/\s*\|\s*|\s+[–—-]\s+|\s*,\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length >= 2) return { title: parts[0], company: parts[1] };
  return { title: parts[0] ?? null, company: null };
}

function findExperience(lines: string[]): ParsedResumeData["experience"] {
  const results: ParsedResumeData["experience"] = [];
  let inExperience = false;
  let linesRead = 0;

  for (const raw of lines) {
    const line = cleanLine(raw);
    if (!line) continue;
    if (/^(?:work |professional |employment )?experience\s*:?|অভিজ্ঞতা\s*:?/i.test(line)) {
      inExperience = true;
      linesRead = 0;
      continue;
    }
    if (inExperience && isLikelySectionHeading(line)) {
      inExperience = false;
      continue;
    }
    if (inExperience) linesRead += 1;
    if (inExperience && linesRead > 16) continue;

    const years = parseRangeYears(line);
    const hasDateRange = /\b(?:19|20)\d{2}\b/.test(normalizeDigits(line));
    const looksLikeRole = ROLE_WORDS.test(line);
    if ((!inExperience && !hasDateRange) || (!inExperience && !looksLikeRole)) continue;
    if (inExperience && !hasDateRange && !looksLikeRole) continue;

    const { title, company } = splitRoleAndCompany(line);
    if (!title || title.length > 120) continue;
    const key = `${title.toLowerCase()}|${(company ?? "").toLowerCase()}|${years ?? ""}`;
    if (
      results.some(
        (item) =>
          `${item.title?.toLowerCase()}|${item.company?.toLowerCase()}|${item.years ?? ""}` === key,
      )
    ) {
      continue;
    }
    results.push({
      title: title.slice(0, 140),
      company: company?.slice(0, 160) ?? null,
      years,
    });
    if (results.length >= 10) break;
  }
  return results;
}

export function parseResumeTextDeterministically(text: string): ParsedResumeData {
  const lines = normalizeDigits(text).split(/\r?\n/).map(cleanLine).filter(Boolean);
  const dob = findDob(lines);
  const age = calculateAgeFromDob(dob);

  return ResumeSchema.parse({
    full_name: findName(lines),
    dob,
    age,
    location: findLocation(lines),
    skills: findSkills(lines),
    education: findEducation(lines),
    experience: findExperience(lines),
  });
}
