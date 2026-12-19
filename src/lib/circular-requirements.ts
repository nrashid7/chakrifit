export type RequirementsStatus = "parsed" | "partial" | "unknown";

export type ExtractionUsage = {
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
};

export type ExtractionAudit = {
  provider: "rules" | "landmark" | "mistral";
  model: string;
  model_release?: string | null;
  request_id?: string | null;
  models_request_id?: string | null;
  usage?: ExtractionUsage | null;
};

export type ParsedPdfRequirements = {
  matched_post_title: string | null;
  post_match_confidence: number | null;
  required_degrees: string[];
  required_subjects: string[];
  minimum_gpa_or_class: string | null;
  education_notes: string | null;
  min_experience_years: number | null;
  experience_notes: string | null;
  preferred_skills: string[];
  salary_scale: string | null;
  grade: string | null;
  quota_info: string | null;
  district_restrictions: string | null;
  gender_restrictions: string | null;
  min_age: number | null;
  max_age: number | null;
  age_cutoff_date: string | null;
  age_relaxation: string | null;
  vacancy: string | null;
  application_fee: string | null;
  application_start: string | null;
  application_deadline: string | null;
  application_url: string | null;
  selection_process: string | null;
  documents_required: string[];
  special_conditions: string[];
  confidence_score: number | null;
  requirements_status: RequirementsStatus | null;
  parse_notes: string | null;
  ocr_text_excerpt?: string | null;
  extraction_provider?: "rules" | "landmark" | "mistral";
  text_source?: "pdfjs" | "firecrawl" | "mistral" | "unknown";
  extraction_audit?: ExtractionAudit | null;
};

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim());
}

export function normalizeParsedPdf(value: unknown, ocrText: string): ParsedPdfRequirements {
  const record = asRecord(value);
  const provider =
    record.extraction_provider === "rules" ||
    record.extraction_provider === "landmark" ||
    record.extraction_provider === "mistral"
      ? record.extraction_provider
      : "rules";
  const textSource =
    record.text_source === "pdfjs" ||
    record.text_source === "firecrawl" ||
    record.text_source === "mistral"
      ? record.text_source
      : "unknown";
  const status = stringOrNull(record.requirements_status);

  return {
    matched_post_title: stringOrNull(record.matched_post_title),
    post_match_confidence: numberOrNull(record.post_match_confidence),
    required_degrees: stringArray(record.required_degrees),
    required_subjects: stringArray(record.required_subjects),
    minimum_gpa_or_class: stringOrNull(record.minimum_gpa_or_class),
    education_notes: stringOrNull(record.education_notes),
    min_experience_years: numberOrNull(record.min_experience_years),
    experience_notes: stringOrNull(record.experience_notes),
    preferred_skills: stringArray(record.preferred_skills),
    salary_scale: stringOrNull(record.salary_scale),
    grade: stringOrNull(record.grade),
    quota_info: stringOrNull(record.quota_info),
    district_restrictions: stringOrNull(record.district_restrictions),
    gender_restrictions: stringOrNull(record.gender_restrictions),
    min_age: numberOrNull(record.min_age),
    max_age: numberOrNull(record.max_age),
    age_cutoff_date: stringOrNull(record.age_cutoff_date),
    age_relaxation: stringOrNull(record.age_relaxation),
    vacancy: stringOrNull(record.vacancy),
    application_fee: stringOrNull(record.application_fee),
    application_start: stringOrNull(record.application_start),
    application_deadline: stringOrNull(record.application_deadline),
    application_url: stringOrNull(record.application_url),
    selection_process: stringOrNull(record.selection_process),
    documents_required: stringArray(record.documents_required),
    special_conditions: stringArray(record.special_conditions),
    confidence_score: numberOrNull(record.confidence_score),
    requirements_status:
      status === "parsed" || status === "partial" || status === "unknown" ? status : null,
    parse_notes: stringOrNull(record.parse_notes),
    ocr_text_excerpt: ocrText.slice(0, 1000) || null,
    extraction_provider: provider,
    text_source: textSource,
    extraction_audit: (record.extraction_audit as ExtractionAudit | null | undefined) ?? null,
  };
}

export function requirementsStatus(parsed: ParsedPdfRequirements | null): RequirementsStatus {
  if (!parsed) return "unknown";

  const hasKeyRequirements =
    parsed.required_degrees.length > 0 ||
    parsed.required_subjects.length > 0 ||
    parsed.min_experience_years != null ||
    parsed.preferred_skills.length > 0 ||
    parsed.min_age != null ||
    parsed.max_age != null;

  const hasSupportingData =
    parsed.salary_scale != null ||
    parsed.grade != null ||
    parsed.quota_info != null ||
    parsed.district_restrictions != null ||
    parsed.gender_restrictions != null ||
    parsed.vacancy != null ||
    parsed.application_fee != null ||
    parsed.application_start != null ||
    parsed.application_deadline != null ||
    parsed.selection_process != null ||
    parsed.documents_required.length > 0 ||
    parsed.special_conditions.length > 0;

  const status = hasKeyRequirements ? "parsed" : hasSupportingData ? "partial" : "unknown";
  if (
    status === "parsed" &&
    parsed.post_match_confidence != null &&
    parsed.post_match_confidence < 0.5
  ) {
    return "partial";
  }
  return status;
}

export function enrichmentMethod(parsed: ParsedPdfRequirements | null, status: RequirementsStatus) {
  if (status === "unknown") return "failed" as const;
  if (parsed?.extraction_provider === "rules") {
    if (parsed.text_source === "firecrawl") return "firecrawl+rules" as const;
    if (parsed.text_source === "pdfjs") return "pdf_text+rules" as const;
    return "rules" as const;
  }
  if (parsed?.extraction_provider === "landmark") return "mistral_ocr+landmark" as const;
  return "mistral_ocr" as const;
}
