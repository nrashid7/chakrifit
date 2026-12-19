import {
  requirementsStatus,
  type ExtractionAudit,
  type ExtractionUsage,
  type ParsedPdfRequirements,
} from "./circular-requirements.ts";
import type { ParsedResumeData } from "./resume.schemas.ts";

type ScalarFieldType = "text" | "number" | "date" | "datetime";

export type LandmarkField =
  | {
      type: ScalarFieldType;
      instructions?: string;
      integer?: boolean;
    }
  | {
      type: "list";
      items: "text" | "number" | "date";
      instructions?: string;
      integer?: boolean;
    }
  | {
      type: "struct";
      instructions?: string;
      fields: Record<string, LandmarkField>;
    }
  | {
      type: "list";
      instructions?: string;
      items: {
        type: "struct";
        fields: Record<string, LandmarkField>;
      };
    };

type Evidence = {
  start_idx: number;
  end_idx: number;
  text?: string;
};

type Candidate = {
  value?: unknown;
  evidence?: Evidence;
  valid?: boolean;
};

export type LandmarkAnswer = {
  type?: string;
  status?: "bound" | "missing" | "invalid" | "ambiguous" | string;
  value?: unknown;
  binding?: {
    status?: string;
    selected?: number | null;
    candidates?: Candidate[];
    instances?: Array<{
      fields?: Record<string, LandmarkAnswer>;
      confidence?: number | null;
    }>;
  };
  span?: [number, number] | null;
  spans?: Array<[number, number] | null>;
};

export type LandmarkExtractionResponse = {
  id?: string;
  model?: string;
  model_release?: string;
  answers?: Record<string, LandmarkAnswer>;
  usage?: Partial<ExtractionUsage>;
};

export type LandmarkExtractionRequest = {
  model: string;
  state: string;
  fields: Record<string, LandmarkField>;
};

export type JobExtractionContext = {
  jobTitle?: string | null;
  organization?: string | null;
  advertisementNo?: string | null;
  vacancy?: string | null;
  deadline?: string | null;
};

function cleanContext(value: string | null | undefined, maxLength = 180): string {
  return (
    (value ?? "not supplied").replace(/\s+/g, " ").trim().slice(0, maxLength) || "not supplied"
  );
}

export function buildResumeLandmarkRequest(
  text: string,
  model = "landmark-1",
): LandmarkExtractionRequest {
  return {
    model,
    state: text,
    fields: {
      full_name: {
        type: "text",
        instructions:
          "The candidate's own full name. Prefer the name in the resume heading. Ignore father, mother, or referee names.",
      },
      date_of_birth: {
        type: "date",
        instructions:
          "The candidate's date of birth only when the resume explicitly labels it as date of birth or DOB.",
      },
      stated_age: {
        type: "number",
        integer: true,
        instructions: "The candidate's age only when it is explicitly stated in the resume.",
      },
      location: {
        type: "text",
        instructions:
          "The candidate's current city, district, or country. Prefer present address over permanent address.",
      },
      skills: {
        type: "list",
        items: "text",
        instructions:
          "Technical, professional, language, tool, or domain skills explicitly listed in the resume. Keep each skill short.",
      },
      education: {
        type: "list",
        instructions: "One row for each degree, diploma, or school qualification in the resume.",
        items: {
          type: "struct",
          fields: {
            degree: {
              type: "text",
              instructions:
                "The degree or qualification name as written, such as BSc, BBA, HSC, or Diploma.",
            },
            subject: {
              type: "text",
              instructions: "The major, discipline, or group for this qualification.",
            },
            institution: {
              type: "text",
              instructions: "The school, college, university, or awarding institution.",
            },
            graduation_year: {
              type: "number",
              integer: true,
              instructions: "The year this qualification was awarded or is expected to be awarded.",
            },
          },
        },
      },
      experience: {
        type: "list",
        instructions: "One row for each professional work experience entry, most recent first.",
        items: {
          type: "struct",
          fields: {
            title: {
              type: "text",
              instructions: "The job title or role for this work experience.",
            },
            company: {
              type: "text",
              instructions: "The employer or organization for this work experience.",
            },
            start_date: {
              type: "date",
              instructions: "The employment start date for this role when stated.",
            },
            end_date: {
              type: "date",
              instructions:
                "The employment end date for this role when explicitly stated. Do not infer a date from Present or Current.",
            },
            duration_years: {
              type: "number",
              instructions:
                "Full-time duration in years only when the resume explicitly states a duration for this role.",
            },
          },
        },
      },
    },
  };
}

export function buildJobLandmarkRequest(
  text: string,
  context: JobExtractionContext,
  model = "landmark-1",
): LandmarkExtractionRequest {
  const target = cleanContext(context.jobTitle);
  const organization = cleanContext(context.organization);
  const advertisement = cleanContext(context.advertisementNo);
  const targetInstruction = `For the specific target post titled "${target}" at "${organization}" (advertisement ${advertisement}). Do not merge requirements from another post in the same circular.`;

  return {
    model,
    state: text,
    fields: {
      matched_post_title: {
        type: "text",
        instructions: `The exact title of the target post as it appears in the circular. ${targetInstruction}`,
      },
      required_degrees: {
        type: "list",
        items: "text",
        instructions: `Degree level names only, such as BSc, Bachelor, Master, Diploma, HSC, or SSC, required for the target post. Exclude subjects. ${targetInstruction}`,
      },
      required_subjects: {
        type: "list",
        items: "text",
        instructions: `Specific disciplines or majors required for the target post. Exclude degree prefixes. ${targetInstruction}`,
      },
      minimum_gpa_or_class: {
        type: "text",
        instructions: `Minimum GPA, grade, or class condition for the target post. ${targetInstruction}`,
      },
      education_notes: {
        type: "text",
        instructions: `Other education conditions for the target post, such as equivalent qualifications. ${targetInstruction}`,
      },
      min_experience_years: {
        type: "number",
        instructions: `Minimum number of years of experience explicitly required for the target post. ${targetInstruction}`,
      },
      experience_notes: {
        type: "text",
        instructions: `Required experience details, field, or equivalent condition for the target post. ${targetInstruction}`,
      },
      preferred_skills: {
        type: "list",
        items: "text",
        instructions: `Specific skills, software, licenses, or knowledge areas mentioned for the target post. ${targetInstruction}`,
      },
      salary_scale: {
        type: "text",
        instructions: `The full grade and pay scale for the target post. ${targetInstruction}`,
      },
      grade: {
        type: "text",
        instructions: `The grade designation for the target post. ${targetInstruction}`,
      },
      quota_info: {
        type: "text",
        instructions: `Quota or reservation details for the target post. ${targetInstruction}`,
      },
      district_restrictions: {
        type: "text",
        instructions: `District or geographic eligibility restrictions for the target post. ${targetInstruction}`,
      },
      gender_restrictions: {
        type: "text",
        instructions: `Gender restrictions explicitly stated for the target post. ${targetInstruction}`,
      },
      min_age: {
        type: "number",
        integer: true,
        instructions: `Minimum age in years for the target post. ${targetInstruction}`,
      },
      max_age: {
        type: "number",
        integer: true,
        instructions: `Maximum age in years for the target post. ${targetInstruction}`,
      },
      age_cutoff_date: {
        type: "text",
        instructions: `The stated age calculation reference date or cutoff wording for the target post. ${targetInstruction}`,
      },
      age_relaxation: {
        type: "text",
        instructions: `Age relaxation rule for the target post. ${targetInstruction}`,
      },
      vacancy: {
        type: "text",
        instructions: `The vacancy count or post count for the target post, preserving the source wording. ${targetInstruction}`,
      },
      application_fee: {
        type: "text",
        instructions: `The application fee for the target post, including category wording when relevant. ${targetInstruction}`,
      },
      application_start: {
        type: "date",
        instructions: `The date online applications open for the target post. ${targetInstruction}`,
      },
      application_deadline: {
        type: "date",
        instructions: `The application deadline date for the target post. ${targetInstruction}`,
      },
      application_url: {
        type: "text",
        instructions: `The official online application URL explicitly printed for the target post. ${targetInstruction}`,
      },
      selection_process: {
        type: "text",
        instructions: `The stages of the selection process for the target post. ${targetInstruction}`,
      },
      documents_required: {
        type: "list",
        items: "text",
        instructions: `Documents that applicants must submit for the target post. ${targetInstruction}`,
      },
      special_conditions: {
        type: "list",
        items: "text",
        instructions: `Other mandatory conditions or instructions for applicants to the target post. ${targetInstruction}`,
      },
    },
  };
}

function codePoints(text: string): string[] {
  return Array.from(text);
}

function spanMatches(
  chars: string[],
  span: [number, number] | null | undefined,
  expectedText?: string,
): boolean {
  if (!span) return true;
  const [start, end] = span;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > chars.length
  ) {
    return false;
  }
  if (expectedText == null) return true;
  return chars.slice(start, end).join("") === expectedText;
}

function scalarEvidenceIsValid(answer: LandmarkAnswer, chars: string[]): boolean {
  const candidates = answer.binding?.candidates;
  const selected = answer.binding?.selected;
  if (
    typeof selected === "number" &&
    Number.isInteger(selected) &&
    candidates &&
    candidates[selected]
  ) {
    const evidence = candidates[selected].evidence;
    return !evidence || spanMatches(chars, [evidence.start_idx, evidence.end_idx], evidence.text);
  }
  return spanMatches(chars, answer.span);
}

function isAcceptedStatus(status: string | undefined, allowAmbiguous: boolean): boolean {
  return status === "bound" || (allowAmbiguous && status === "ambiguous");
}

function normalizeDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) return null;
  const normalized = `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(`${normalized}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : normalized;
}

function readText(
  answer: LandmarkAnswer | undefined,
  chars: string[],
  allowAmbiguous = false,
): string | null {
  if (!answer || !isAcceptedStatus(answer.status, allowAmbiguous)) return null;
  if (!scalarEvidenceIsValid(answer, chars)) return null;
  if (typeof answer.value !== "string") return null;
  const value = answer.value.replace(/\s+/g, " ").trim();
  return value || null;
}

function readNumber(
  answer: LandmarkAnswer | undefined,
  chars: string[],
  options: { integer?: boolean; min?: number; max?: number; allowAmbiguous?: boolean } = {},
): number | null {
  if (!answer || !isAcceptedStatus(answer.status, options.allowAmbiguous ?? false)) return null;
  if (!scalarEvidenceIsValid(answer, chars)) return null;
  if (typeof answer.value !== "number" || !Number.isFinite(answer.value)) return null;
  if (options.integer && !Number.isInteger(answer.value)) return null;
  if (options.min != null && answer.value < options.min) return null;
  if (options.max != null && answer.value > options.max) return null;
  return answer.value;
}

function readDate(
  answer: LandmarkAnswer | undefined,
  chars: string[],
  allowAmbiguous = false,
): string | null {
  if (!answer || !isAcceptedStatus(answer.status, allowAmbiguous)) return null;
  if (!scalarEvidenceIsValid(answer, chars)) return null;
  return normalizeDate(answer.value);
}

function listEvidenceIsValid(answer: LandmarkAnswer, chars: string[], index: number): boolean {
  const span = answer.spans?.[index];
  if (span) return spanMatches(chars, span);
  const candidate = answer.binding?.candidates?.[index];
  if (candidate?.evidence) {
    return spanMatches(
      chars,
      [candidate.evidence.start_idx, candidate.evidence.end_idx],
      candidate.evidence.text,
    );
  }
  return true;
}

function readTextList(
  answer: LandmarkAnswer | undefined,
  chars: string[],
  allowAmbiguous = false,
): string[] {
  if (!answer || !isAcceptedStatus(answer.status, allowAmbiguous)) return [];
  if (!Array.isArray(answer.value)) return [];
  return answer.value.flatMap((item, index) => {
    if (typeof item !== "string" || !listEvidenceIsValid(answer, chars, index)) return [];
    const value = item.replace(/\s+/g, " ").trim();
    return value ? [value] : [];
  });
}

function childValueIsUsable(
  field: LandmarkAnswer | undefined,
  rowValue: unknown,
  chars: string[],
): boolean {
  if (!field) return rowValue != null;
  if (!isAcceptedStatus(field.status, true)) return false;
  if (field.value != null && !scalarEvidenceIsValid(field, chars)) return false;
  return true;
}

function readStructRows(
  answer: LandmarkAnswer | undefined,
  chars: string[],
): Array<{ row: Record<string, unknown>; fields: Record<string, LandmarkAnswer> }> {
  if (!answer || !isAcceptedStatus(answer.status, true) || !Array.isArray(answer.value)) return [];
  const instances = answer.binding?.instances ?? [];
  return answer.value.flatMap((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    const fields = instances[index]?.fields ?? {};
    const usable = Object.entries(row).some(([key, value]) =>
      childValueIsUsable(fields[key], value, chars),
    );
    return usable ? [{ row, fields }] : [];
  });
}

function readRowText(
  row: Record<string, unknown>,
  fields: Record<string, LandmarkAnswer>,
  key: string,
  chars: string[],
): string | null {
  const field = fields[key];
  const value = field?.value ?? row[key];
  if (!childValueIsUsable(field, value, chars) || typeof value !== "string") return null;
  return value.replace(/\s+/g, " ").trim() || null;
}

function readRowNumber(
  row: Record<string, unknown>,
  fields: Record<string, LandmarkAnswer>,
  key: string,
  chars: string[],
  options: { integer?: boolean; min?: number; max?: number } = {},
): number | null {
  const field = fields[key];
  const value = field?.value ?? row[key];
  if (!childValueIsUsable(field, value, chars)) return null;
  return readNumber(
    { status: field?.status ?? "bound", value, span: field?.span, binding: field?.binding },
    chars,
    { ...options, allowAmbiguous: true },
  );
}

function readRowDate(
  row: Record<string, unknown>,
  fields: Record<string, LandmarkAnswer>,
  key: string,
  chars: string[],
): string | null {
  const field = fields[key];
  const value = field?.value ?? row[key];
  if (!childValueIsUsable(field, value, chars)) return null;
  return readDate(
    { status: field?.status ?? "bound", value, span: field?.span, binding: field?.binding },
    chars,
    true,
  );
}

export function calculateAgeFromDob(
  dob: string | null | undefined,
  now = new Date(),
): number | null {
  const normalized = normalizeDate(dob);
  if (!normalized) return null;
  const [year, month, day] = normalized.split("-").map(Number);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const currentYear = Number(parts.find((part) => part.type === "year")?.value);
  const currentMonth = Number(parts.find((part) => part.type === "month")?.value);
  const currentDay = Number(parts.find((part) => part.type === "day")?.value);
  if (!currentYear || !currentMonth || !currentDay) return null;
  let age = currentYear - year;
  const monthDiff = currentMonth - month;
  if (monthDiff < 0 || (monthDiff === 0 && currentDay < day)) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}

function normalizeDegree(value: string | null): string | null {
  if (!value) return null;
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!normalized) return null;
  if (/\b(phd|ph d|doctorate|doctoral)\b/.test(normalized)) return "PhD";
  if (/\b(master|masters|msc|m sc|ma|mba|mss|m com)\b/.test(normalized)) return "Master";
  if (/\b(diploma|associate)\b/.test(normalized)) return "Diploma";
  if (
    /\b(bachelor|bachelors|bsc|b sc|ba|bba|beng|b eng|bss|b com|undergraduate)\b/.test(normalized)
  ) {
    return "Bachelor";
  }
  if (/\b(hsc|higher secondary|intermediate)\b/.test(normalized)) return "HSC";
  if (/\b(ssc|secondary school certificate|secondary)\b/.test(normalized)) return "SSC";
  return value.trim().slice(0, 80);
}

function yearsBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const startDate = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
    return null;
  }
  const years = (endDate.getTime() - startDate.getTime()) / (365.2425 * 24 * 60 * 60 * 1000);
  return Math.round(years * 10) / 10;
}

export function mapResumeLandmarkResponse(
  state: string,
  response: LandmarkExtractionResponse,
): ParsedResumeData {
  const chars = codePoints(state);
  const answers = response.answers ?? {};
  const dob = readDate(answers.date_of_birth, chars, true);
  const statedAge = readNumber(answers.stated_age, chars, {
    integer: true,
    min: 14,
    max: 100,
    allowAmbiguous: true,
  });
  const calculatedAge = calculateAgeFromDob(dob);

  const education = readStructRows(answers.education, chars)
    .map(({ row, fields }) => ({
      degree: normalizeDegree(readRowText(row, fields, "degree", chars)),
      subject: readRowText(row, fields, "subject", chars)?.slice(0, 120) ?? null,
      institution: readRowText(row, fields, "institution", chars)?.slice(0, 160) ?? null,
      graduation_year: readRowNumber(row, fields, "graduation_year", chars, {
        integer: true,
        min: 1950,
        max: new Date().getFullYear() + 10,
      }),
    }))
    .filter((item) => item.degree || item.subject || item.institution);

  const experience = readStructRows(answers.experience, chars)
    .map(({ row, fields }) => {
      const start = readRowDate(row, fields, "start_date", chars);
      const end = readRowDate(row, fields, "end_date", chars);
      const explicitYears = readRowNumber(row, fields, "duration_years", chars, {
        min: 0,
        max: 60,
      });
      const years = yearsBetween(start, end) ?? explicitYears;
      return {
        title: readRowText(row, fields, "title", chars)?.slice(0, 140) ?? null,
        company: readRowText(row, fields, "company", chars)?.slice(0, 160) ?? null,
        years: years == null ? null : Math.round(years * 10) / 10,
      };
    })
    .filter((item) => item.title || item.company);

  const skills = Array.from(
    new Set(
      readTextList(answers.skills, chars, true)
        .map((skill) => skill.slice(0, 80))
        .filter(Boolean),
    ),
  ).slice(0, 40);

  return {
    full_name: readText(answers.full_name, chars, true)?.slice(0, 140) ?? null,
    dob,
    age: calculatedAge ?? statedAge,
    location: readText(answers.location, chars, true)?.slice(0, 160) ?? null,
    skills,
    education,
    experience,
  };
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function mapJobLandmarkResponse(
  state: string,
  response: LandmarkExtractionResponse,
  context: JobExtractionContext,
  audit?: ExtractionAudit | null,
): ParsedPdfRequirements {
  const chars = codePoints(state);
  const answers = response.answers ?? {};
  const text = (key: string, maxLength = 1000) =>
    readText(answers[key], chars, false)?.slice(0, maxLength) ?? null;

  const matchedPostTitle = text("matched_post_title", 220);
  const requiredDegrees = readTextList(answers.required_degrees, chars)
    .map((item) => item.slice(0, 80))
    .slice(0, 20);
  const requiredSubjects = readTextList(answers.required_subjects, chars)
    .map((item) => item.slice(0, 120))
    .slice(0, 20);
  const preferredSkills = readTextList(answers.preferred_skills, chars)
    .map((item) => item.slice(0, 100))
    .slice(0, 30);
  const documentsRequired = readTextList(answers.documents_required, chars)
    .map((item) => item.slice(0, 160))
    .slice(0, 30);
  const specialConditions = readTextList(answers.special_conditions, chars)
    .map((item) => item.slice(0, 240))
    .slice(0, 30);

  const parsed: ParsedPdfRequirements = {
    matched_post_title: matchedPostTitle,
    post_match_confidence: null,
    required_degrees: requiredDegrees,
    required_subjects: requiredSubjects,
    minimum_gpa_or_class: text("minimum_gpa_or_class", 240),
    education_notes: text("education_notes"),
    min_experience_years: readNumber(answers.min_experience_years, chars, {
      min: 0,
      max: 40,
    }),
    experience_notes: text("experience_notes"),
    preferred_skills: preferredSkills,
    salary_scale: text("salary_scale", 400),
    grade: text("grade", 120),
    quota_info: text("quota_info", 500),
    district_restrictions: text("district_restrictions", 500),
    gender_restrictions: text("gender_restrictions", 400),
    min_age: readNumber(answers.min_age, chars, { integer: true, min: 14, max: 80 }),
    max_age: readNumber(answers.max_age, chars, { integer: true, min: 14, max: 80 }),
    age_cutoff_date: text("age_cutoff_date", 400),
    age_relaxation: text("age_relaxation", 500),
    vacancy: text("vacancy", 120),
    application_fee: text("application_fee", 400),
    application_start: readDate(answers.application_start, chars),
    application_deadline: readDate(answers.application_deadline, chars),
    application_url: text("application_url", 500),
    selection_process: text("selection_process", 800),
    documents_required: documentsRequired,
    special_conditions: specialConditions,
    confidence_score: null,
    requirements_status: null,
    parse_notes: null,
    ocr_text_excerpt: state.slice(0, 1000) || null,
    extraction_provider: "landmark",
    extraction_audit: audit ?? null,
  };

  const targetTitle = normalizeTitle(context.jobTitle ?? "");
  const stateTitle = normalizeTitle(state);
  const answerTitle = normalizeTitle(matchedPostTitle ?? "");
  const titleConfirmed =
    !!targetTitle &&
    (stateTitle.includes(targetTitle) ||
      (!!answerTitle && (answerTitle.includes(targetTitle) || targetTitle.includes(answerTitle))));

  const hasKeyRequirements =
    parsed.required_degrees.length > 0 ||
    parsed.required_subjects.length > 0 ||
    parsed.min_experience_years != null ||
    parsed.preferred_skills.length > 0 ||
    parsed.min_age != null ||
    parsed.max_age != null;

  parsed.post_match_confidence = titleConfirmed ? (hasKeyRequirements ? 0.92 : 0.75) : 0.35;

  const nonMissingAnswers = Object.values(answers).filter(
    (answer) => answer.status === "bound" && answer.value != null,
  ).length;
  const answerCount = Math.max(1, Object.keys(answers).length);
  parsed.confidence_score = Number(
    Math.min(0.99, 0.35 + (nonMissingAnswers / answerCount) * 0.64).toFixed(2),
  );
  parsed.requirements_status = requirementsStatus(parsed);

  if (!titleConfirmed) {
    parsed.parse_notes =
      "The exact target post title was not confirmed in the converted circular text.";
  } else if (!hasKeyRequirements) {
    parsed.parse_notes =
      "Supporting details were extracted, but core education, age, or experience requirements were not found.";
  }

  return parsed;
}
