// deno-lint-ignore-file no-explicit-any
type LandmarkAnswer = {
  status?: string;
  value?: unknown;
  span?: [number, number] | null;
  spans?: Array<[number, number] | null>;
  binding?: {
    selected?: number | null;
    candidates?: Array<{
      evidence?: { start_idx: number; end_idx: number; text?: string };
    }>;
  };
};

type JobContext = {
  jobTitle?: string | null;
  organization?: string | null;
  advertisementNo?: string | null;
};

function clean(value: string | null | undefined, max = 180) {
  return (value ?? "not supplied").replace(/\s+/g, " ").trim().slice(0, max) || "not supplied";
}

function buildFields(context: JobContext) {
  const target = clean(context.jobTitle);
  const organization = clean(context.organization);
  const advertisement = clean(context.advertisementNo);
  const scope = `For the specific target post titled "${target}" at "${organization}" (advertisement ${advertisement}). Do not merge requirements from another post in the same circular.`;
  return {
    matched_post_title: {
      type: "text",
      instructions: `The exact title of the target post as it appears in the circular. ${scope}`,
    },
    required_degrees: {
      type: "list",
      items: "text",
      instructions: `Degree level names only, such as BSc, Bachelor, Master, Diploma, HSC, or SSC, required for the target post. Exclude subjects. ${scope}`,
    },
    required_subjects: {
      type: "list",
      items: "text",
      instructions: `Specific disciplines or majors required for the target post. Exclude degree prefixes. ${scope}`,
    },
    minimum_gpa_or_class: {
      type: "text",
      instructions: `Minimum GPA, grade, or class condition for the target post. ${scope}`,
    },
    education_notes: {
      type: "text",
      instructions: `Other education conditions for the target post. ${scope}`,
    },
    min_experience_years: {
      type: "number",
      instructions: `Minimum years of experience explicitly required for the target post. ${scope}`,
    },
    experience_notes: {
      type: "text",
      instructions: `Required experience details or equivalent condition for the target post. ${scope}`,
    },
    preferred_skills: {
      type: "list",
      items: "text",
      instructions: `Specific skills, software, licenses, or knowledge areas mentioned for the target post. ${scope}`,
    },
    salary_scale: {
      type: "text",
      instructions: `The full grade and pay scale for the target post. ${scope}`,
    },
    grade: { type: "text", instructions: `The grade designation for the target post. ${scope}` },
    quota_info: {
      type: "text",
      instructions: `Quota or reservation details for the target post. ${scope}`,
    },
    district_restrictions: {
      type: "text",
      instructions: `District or geographic eligibility restrictions for the target post. ${scope}`,
    },
    gender_restrictions: {
      type: "text",
      instructions: `Gender restrictions explicitly stated for the target post. ${scope}`,
    },
    min_age: {
      type: "number",
      integer: true,
      instructions: `Minimum age in years for the target post. ${scope}`,
    },
    max_age: {
      type: "number",
      integer: true,
      instructions: `Maximum age in years for the target post. ${scope}`,
    },
    age_cutoff_date: {
      type: "text",
      instructions: `The stated age calculation reference date or cutoff wording for the target post. ${scope}`,
    },
    age_relaxation: {
      type: "text",
      instructions: `Age relaxation rule for the target post. ${scope}`,
    },
    vacancy: {
      type: "text",
      instructions: `The vacancy count or post count for the target post. ${scope}`,
    },
    application_fee: {
      type: "text",
      instructions: `The application fee for the target post. ${scope}`,
    },
    application_start: {
      type: "date",
      instructions: `The date online applications open for the target post. ${scope}`,
    },
    application_deadline: {
      type: "date",
      instructions: `The application deadline date for the target post. ${scope}`,
    },
    application_url: {
      type: "text",
      instructions: `The official online application URL explicitly printed for the target post. ${scope}`,
    },
    selection_process: {
      type: "text",
      instructions: `The stages of the selection process for the target post. ${scope}`,
    },
    documents_required: {
      type: "list",
      items: "text",
      instructions: `Documents that applicants must submit for the target post. ${scope}`,
    },
    special_conditions: {
      type: "list",
      items: "text",
      instructions: `Other mandatory conditions for applicants to the target post. ${scope}`,
    },
  };
}

function validSpan(chars: string[], span: [number, number] | null | undefined, expected?: string) {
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
  return expected == null || chars.slice(start, end).join("") === expected;
}

function validScalar(answer: LandmarkAnswer | undefined, chars: string[]) {
  if (!answer || answer.status !== "bound") return false;
  const selected = answer.binding?.selected;
  const candidate =
    typeof selected === "number" && Number.isInteger(selected)
      ? answer.binding?.candidates?.[selected]
      : undefined;
  if (candidate?.evidence) {
    return validSpan(
      chars,
      [candidate.evidence.start_idx, candidate.evidence.end_idx],
      candidate.evidence.text,
    );
  }
  return validSpan(chars, answer.span);
}

function readText(answers: Record<string, LandmarkAnswer>, key: string, chars: string[]) {
  const answer = answers[key];
  if (!validScalar(answer, chars) || typeof answer?.value !== "string") return null;
  return answer.value.replace(/\s+/g, " ").trim().slice(0, 1000) || null;
}

function readNumber(
  answers: Record<string, LandmarkAnswer>,
  key: string,
  chars: string[],
  min: number,
  max: number,
) {
  const answer = answers[key];
  if (!validScalar(answer, chars) || typeof answer?.value !== "number") return null;
  if (!Number.isFinite(answer.value) || answer.value < min || answer.value > max) return null;
  return answer.value;
}

function readDate(answers: Record<string, LandmarkAnswer>, key: string, chars: string[]) {
  const value = readText(answers, key, chars);
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function readTextList(answers: Record<string, LandmarkAnswer>, key: string, chars: string[]) {
  const answer = answers[key];
  if (!answer || answer.status !== "bound" || !Array.isArray(answer.value)) return [];
  return answer.value.flatMap((item, index) => {
    if (typeof item !== "string") return [];
    const span = answer.spans?.[index];
    if (span && !validSpan(chars, span)) return [];
    const candidate = answer.binding?.candidates?.[index];
    if (
      candidate?.evidence &&
      !validSpan(
        chars,
        [candidate.evidence.start_idx, candidate.evidence.end_idx],
        candidate.evidence.text,
      )
    ) {
      return [];
    }
    const value = item.replace(/\s+/g, " ").trim();
    return value ? [value.slice(0, 240)] : [];
  });
}

export async function extractJobWithLandmark(text: string, context: JobContext) {
  const apiKey = Deno.env.get("LANDMARK_API_KEY")?.trim();
  if (!apiKey) return null;
  const model = Deno.env.get("LANDMARK_MODEL")?.trim() || "landmark-1";
  const timeout = Math.min(
    300_000,
    Math.max(10_000, Number(Deno.env.get("LANDMARK_REQUEST_TIMEOUT_MS")) || 120_000),
  );

  let response: Response;
  try {
    response = await fetch("https://api.landbase.com/inference/extractions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ model, state: text, fields: buildFields(context) }),
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new Error(
      "Landmark request timed out or could not be reached; check usage before retrying",
    );
  }

  const bodyText = await response.text();
  let body: Record<string, any>;
  try {
    body = JSON.parse(bodyText);
  } catch {
    throw new Error(`Landmark returned HTTP ${response.status} with an unreadable body`);
  }
  if (!response.ok) {
    const code = body?.error ?? body?.detail?.code ?? body?.detail ?? `HTTP ${response.status}`;
    throw new Error(`Landmark extraction failed (${response.status} ${String(code)})`);
  }
  if (!body?.answers || typeof body.answers !== "object") {
    throw new Error("Landmark returned no extraction answers");
  }

  const chars = Array.from(text);
  const answers = body.answers as Record<string, LandmarkAnswer>;
  const matchedPostTitle = readText(answers, "matched_post_title", chars);
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const target = normalize(context.jobTitle ?? "");
  const answerTitle = normalize(matchedPostTitle ?? "");
  const titleConfirmed =
    !!target &&
    (normalize(text).includes(target) ||
      (!!answerTitle && (answerTitle.includes(target) || target.includes(answerTitle))));

  const parsed = {
    matched_post_title: matchedPostTitle,
    post_match_confidence: 0,
    required_degrees: readTextList(answers, "required_degrees", chars).slice(0, 20),
    required_subjects: readTextList(answers, "required_subjects", chars).slice(0, 20),
    minimum_gpa_or_class: readText(answers, "minimum_gpa_or_class", chars),
    education_notes: readText(answers, "education_notes", chars),
    min_experience_years: readNumber(answers, "min_experience_years", chars, 0, 40),
    experience_notes: readText(answers, "experience_notes", chars),
    preferred_skills: readTextList(answers, "preferred_skills", chars).slice(0, 30),
    salary_scale: readText(answers, "salary_scale", chars),
    grade: readText(answers, "grade", chars),
    quota_info: readText(answers, "quota_info", chars),
    district_restrictions: readText(answers, "district_restrictions", chars),
    gender_restrictions: readText(answers, "gender_restrictions", chars),
    min_age: readNumber(answers, "min_age", chars, 14, 80),
    max_age: readNumber(answers, "max_age", chars, 14, 80),
    age_cutoff_date: readText(answers, "age_cutoff_date", chars),
    age_relaxation: readText(answers, "age_relaxation", chars),
    vacancy: readText(answers, "vacancy", chars),
    application_fee: readText(answers, "application_fee", chars),
    application_start: readDate(answers, "application_start", chars),
    application_deadline: readDate(answers, "application_deadline", chars),
    application_url: readText(answers, "application_url", chars),
    selection_process: readText(answers, "selection_process", chars),
    documents_required: readTextList(answers, "documents_required", chars).slice(0, 30),
    special_conditions: readTextList(answers, "special_conditions", chars).slice(0, 30),
    confidence_score: null as number | null,
    parse_notes: null as string | null,
    ocr_text_excerpt: text.slice(0, 1000),
    extraction_provider: "landmark",
    extraction_audit: {
      provider: "landmark",
      model: body.model ?? model,
      model_release: body.model_release ?? null,
      request_id: response.headers.get("x-request-id"),
      models_request_id: response.headers.get("x-models-request-id") ?? body.id ?? null,
      usage: body.usage ?? null,
    },
  };
  const hasKeyRequirements =
    parsed.required_degrees.length > 0 ||
    parsed.required_subjects.length > 0 ||
    parsed.min_experience_years != null ||
    parsed.preferred_skills.length > 0 ||
    parsed.min_age != null ||
    parsed.max_age != null;
  parsed.post_match_confidence = titleConfirmed ? (hasKeyRequirements ? 0.92 : 0.75) : 0.35;
  const found = Object.values(answers).filter(
    (answer) => answer.status === "bound" && answer.value != null,
  ).length;
  parsed.confidence_score = Number(
    Math.min(0.99, 0.35 + (found / Math.max(1, Object.keys(answers).length)) * 0.64).toFixed(2),
  );
  if (!titleConfirmed) {
    parsed.parse_notes = "The exact target post title was not confirmed in the circular text.";
  } else if (!hasKeyRequirements) {
    parsed.parse_notes = "Supporting details were found, but core requirements were not.";
  }
  return parsed;
}
