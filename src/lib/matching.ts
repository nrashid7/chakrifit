// Deterministic eligibility evaluation. LLMs extract requirements during
// ingestion; they are not called for individual user-job combinations.

export type EligibilityStatus =
  | "eligible"
  | "potentially_eligible"
  | "needs_verification"
  | "not_eligible"
  | "insufficient_information";

export type RequirementStatus = "met" | "unmet" | "unknown" | "verify" | "preference";

export type ParsedProfile = {
  dob?: string | null;
  age?: number | null;
  education?: Array<{
    degree?: string;
    subject?: string;
    institution?: string;
    graduation_year?: number;
  }>;
  experience?: Array<{ title?: string; company?: string; years?: number }>;
  skills?: string[];
  location?: string;
};

export type JobRequirements = {
  requirements_status?: "parsed" | "partial" | "unknown";
  confidence?: number | null;
  max_age?: number | null;
  min_age?: number | null;
  age_cutoff_date?: string | null;
  age_relaxation?: string | null;
  required_degrees?: string[];
  required_subjects?: string[];
  minimum_gpa_or_class?: string | null;
  education_notes?: string | null;
  min_experience_years?: number | null;
  preferred_skills?: string[];
  district_restrictions?: string | null;
  gender_restrictions?: string | null;
  quota_info?: string | null;
  special_conditions?: string[];
};

export type EligibilityReason = {
  key: string;
  label: string;
  status: RequirementStatus;
  detail: string;
  source_text?: string | null;
};

export type MatchResult = {
  score: number;
  status: EligibilityStatus;
  requirements: EligibilityReason[];
  reasons: {
    positives: string[];
    negatives: string[];
    missing: string[];
    verification: string[];
    assumptions: string[];
  };
  explanation: string;
};

const DEGREE_RANK: Record<string, number> = {
  none: 0,
  ssc: 1,
  hsc: 2,
  diploma: 3,
  bachelor: 4,
  bsc: 4,
  ba: 4,
  bba: 4,
  beng: 4,
  master: 5,
  msc: 5,
  ma: 5,
  mba: 5,
  phd: 6,
};

const DEGREE_TERMS = Object.keys(DEGREE_RANK).sort((a, b) => b.length - a.length);

function normalize(value?: string | null): string {
  return (value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}#+.\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toWesternDigits(value: string): string {
  return value
    .replace(/[০-৯]/g, (digit) => String("০১২৩৪৫৬৭৮৯".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

function degreeRank(degree?: string | null): number {
  const normalized = normalize(degree);
  if (!normalized) return 0;
  for (const term of DEGREE_TERMS) {
    if (term === "ba" || term === "ma") {
      if (normalized === term || normalized.includes(`${term} `)) return DEGREE_RANK[term];
      continue;
    }
    if (normalized.includes(term)) return DEGREE_RANK[term];
  }
  return 0;
}

function totalExperienceYears(profile: ParsedProfile): number {
  return (profile.experience ?? []).reduce((sum, job) => sum + (Number(job.years) || 0), 0);
}

function subjectMatches(required: string, supplied: string): boolean {
  const left = normalize(required);
  const right = normalize(supplied);
  if (!left || !right) return false;
  return left === right || left.includes(right) || right.includes(left);
}

function calculateAge(dob?: string | null, cutoff?: string | null): number | null {
  if (!dob) return null;
  const birthDate = new Date(dob);
  const cutoffDate = cutoff ? new Date(cutoff) : new Date();
  if (Number.isNaN(birthDate.getTime()) || Number.isNaN(cutoffDate.getTime())) return null;

  let age = cutoffDate.getUTCFullYear() - birthDate.getUTCFullYear();
  const monthDelta = cutoffDate.getUTCMonth() - birthDate.getUTCMonth();
  if (monthDelta < 0 || (monthDelta === 0 && cutoffDate.getUTCDate() < birthDate.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

function parseCutoffDate(value?: string | null): string | null {
  if (!value) return null;
  const western = toWesternDigits(value).trim();
  const iso = western.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) {
    const [, year, month, day] = iso;
    const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
  }

  const parsed = new Date(western);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function hasText(value?: string | null): boolean {
  return !!normalize(value);
}

function addReason(result: MatchResult, reason: EligibilityReason): void {
  result.requirements.push(reason);
  if (reason.status === "met") result.reasons.positives.push(reason.detail);
  if (reason.status === "preference" && reason.detail) result.reasons.positives.push(reason.detail);
  if (reason.status === "unmet") result.reasons.negatives.push(reason.detail);
  if (reason.status === "unknown") result.reasons.missing.push(reason.detail);
  if (reason.status === "verify") result.reasons.verification.push(reason.detail);
}

function buildExplanation(result: MatchResult): string {
  const summary =
    result.status === "eligible"
      ? "The available official requirements appear to be met."
      : result.status === "potentially_eligible"
        ? "You appear to meet the known requirements, but the circular data is not complete enough for a confirmed match."
        : result.status === "needs_verification"
          ? "No confirmed disqualifier was found, but some conditions need manual verification."
          : result.status === "not_eligible"
            ? "At least one mandatory requirement is not met."
            : "There is not enough information to assess this job reliably.";

  const details: string[] = [];
  if (result.reasons.positives.length) details.push(`Met: ${result.reasons.positives[0]}`);
  if (result.reasons.negatives.length) details.push(`Not met: ${result.reasons.negatives[0]}`);
  if (result.reasons.missing.length) details.push(`Missing: ${result.reasons.missing[0]}`);
  if (result.reasons.verification.length) details.push(`Verify: ${result.reasons.verification[0]}`);
  if (result.reasons.assumptions.length)
    details.push(`Assumption: ${result.reasons.assumptions[0]}`);

  return [summary, ...details].join("\n");
}

export function computeMatch(profile: ParsedProfile, req: JobRequirements): MatchResult {
  const result: MatchResult = {
    score: 0,
    status: "insufficient_information",
    requirements: [],
    reasons: {
      positives: [],
      negatives: [],
      missing: [],
      verification: [],
      assumptions: [],
    },
    explanation: "",
  };

  const cutoff = parseCutoffDate(req.age_cutoff_date);
  if (hasText(req.age_cutoff_date) && !cutoff) {
    result.reasons.assumptions.push(
      "The age cutoff date could not be read, so age was checked as of today.",
    );
  }
  if (cutoff) result.reasons.assumptions.push(`Age was checked as of ${cutoff}.`);

  const effectiveAge = calculateAge(profile.dob, cutoff) ?? profile.age ?? null;
  if (profile.dob && !calculateAge(profile.dob, cutoff) && profile.age != null) {
    result.reasons.assumptions.push(
      "The stored age was used because the date of birth could not be evaluated.",
    );
  }

  if (req.min_age != null || req.max_age != null) {
    if (effectiveAge == null) {
      addReason(result, {
        key: "age",
        label: "Age",
        status: "unknown",
        detail: "Add your date of birth to check the age requirement.",
      });
    } else {
      const belowMinimum = req.min_age != null && effectiveAge < req.min_age;
      const aboveMaximum = req.max_age != null && effectiveAge > req.max_age;
      const range = [
        req.min_age != null ? `minimum ${req.min_age}` : null,
        req.max_age != null ? `maximum ${req.max_age}` : null,
      ]
        .filter(Boolean)
        .join(", ");

      if (belowMinimum || aboveMaximum) {
        addReason(result, {
          key: "age",
          label: "Age",
          status: "unmet",
          detail: `Your age is ${effectiveAge}; the stated limit is ${range}.`,
          source_text: req.age_relaxation,
        });
      } else {
        addReason(result, {
          key: "age",
          label: "Age",
          status: "met",
          detail: `Your age (${effectiveAge}) is within the stated limit (${range}).`,
        });
      }
    }
  } else if (req.requirements_status === "parsed") {
    addReason(result, {
      key: "age",
      label: "Age",
      status: "verify",
      detail: "The circular does not contain a machine-readable age limit.",
    });
  }

  if (hasText(req.age_relaxation)) {
    addReason(result, {
      key: "age-relaxation",
      label: "Age relaxation",
      status: "verify",
      detail: "The circular lists age relaxations. Confirm that any exception applies to you.",
      source_text: req.age_relaxation,
    });
  }

  const userDegrees = (profile.education ?? [])
    .map((item) => degreeRank(item.degree))
    .filter((rank) => rank > 0);
  const userHighestDegree = userDegrees.length ? Math.max(...userDegrees) : 0;
  const requiredDegreeRanks = (req.required_degrees ?? [])
    .map((degree) => degreeRank(degree))
    .filter((rank) => rank > 0);

  if (requiredDegreeRanks.length) {
    const requiredMinimum = Math.min(...requiredDegreeRanks);
    if (!userHighestDegree) {
      addReason(result, {
        key: "education",
        label: "Education",
        status: "unknown",
        detail: "Add your highest completed education to check this requirement.",
      });
    } else if (userHighestDegree >= requiredMinimum) {
      addReason(result, {
        key: "education",
        label: "Education",
        status: "met",
        detail: `Your education meets the stated level: ${req.required_degrees?.join(" / ")}.`,
      });
    } else {
      addReason(result, {
        key: "education",
        label: "Education",
        status: "unmet",
        detail: `The role requires ${req.required_degrees?.join(" / ")} or an accepted equivalent.`,
      });
    }
  } else if (req.requirements_status !== "parsed") {
    addReason(result, {
      key: "education",
      label: "Education",
      status: "unknown",
      detail: "The minimum education requirement has not been extracted from the circular.",
    });
  }

  const requiredSubjects = (req.required_subjects ?? []).map((subject) => ({
    raw: subject,
    normalized: normalize(subject),
  }));
  if (requiredSubjects.length) {
    const suppliedSubjects = (profile.education ?? [])
      .map((item) => normalize(item.subject))
      .filter(Boolean);
    if (!suppliedSubjects.length) {
      addReason(result, {
        key: "subject",
        label: "Subject",
        status: "unknown",
        detail: "Add your degree subject to check the field-of-study requirement.",
      });
    } else {
      const matched = requiredSubjects.find((required) =>
        suppliedSubjects.some((supplied) => subjectMatches(required.normalized, supplied)),
      );
      if (matched) {
        addReason(result, {
          key: "subject",
          label: "Subject",
          status: "met",
          detail: `Your subject matches the stated field: ${matched.raw}.`,
        });
      } else {
        addReason(result, {
          key: "subject",
          label: "Subject",
          status: "unmet",
          detail: `The stated accepted subject is ${req.required_subjects?.join(" / ")}.`,
        });
      }
    }
  }

  if (req.min_experience_years != null) {
    const years = totalExperienceYears(profile);
    if (years >= req.min_experience_years) {
      addReason(result, {
        key: "experience",
        label: "Experience",
        status: "met",
        detail: `Your ${years} year(s) of experience meets the stated minimum of ${req.min_experience_years}.`,
      });
    } else {
      addReason(result, {
        key: "experience",
        label: "Experience",
        status: "unmet",
        detail: `The role requires ${req.min_experience_years} year(s); your profile shows ${years}.`,
      });
    }
  }

  if (hasText(req.minimum_gpa_or_class) || hasText(req.education_notes)) {
    addReason(result, {
      key: "education-conditions",
      label: "Education conditions",
      status: "verify",
      detail: "The circular has additional GPA, class, or education conditions.",
      source_text: [req.minimum_gpa_or_class, req.education_notes].filter(Boolean).join(" "),
    });
  }

  const preferredSkills = (req.preferred_skills ?? []).map(normalize).filter(Boolean);
  if (preferredSkills.length) {
    const userSkills = (profile.skills ?? []).map(normalize).filter(Boolean);
    const matched = preferredSkills.filter((required) =>
      userSkills.some((supplied) => subjectMatches(required, supplied)),
    );
    addReason(result, {
      key: "skills",
      label: "Preferred skills",
      status: "preference",
      detail: matched.length
        ? `Matching preferred skills: ${matched.join(", ")}.`
        : "No preferred skills matched; these are not treated as mandatory unless the circular says so.",
    });
  }

  const verificationFields: Array<[string, string, string | null | undefined]> = [
    ["district", "District or location restriction", req.district_restrictions],
    ["gender", "Gender restriction", req.gender_restrictions],
    ["quota", "Quota condition", req.quota_info],
  ];
  for (const [key, label, value] of verificationFields) {
    if (!hasText(value)) continue;
    addReason(result, {
      key,
      label,
      status: "verify",
      detail: `${label} is stated in the circular and needs manual confirmation.`,
      source_text: value,
    });
  }

  if ((req.special_conditions ?? []).some(hasText)) {
    addReason(result, {
      key: "special-conditions",
      label: "Special conditions",
      status: "verify",
      detail: "The circular contains additional conditions that need manual review.",
      source_text: (req.special_conditions ?? []).join("; "),
    });
  }

  const unmet = result.requirements.filter((item) => item.status === "unmet");
  const unknown = result.requirements.filter((item) => item.status === "unknown");
  const verify = result.requirements.filter((item) => item.status === "verify");
  const mandatory = result.requirements.filter(
    (item) => item.status === "met" || item.status === "unmet" || item.status === "unknown",
  );

  if (unmet.length) {
    result.status = "not_eligible";
  } else if (unknown.length && !mandatory.some((item) => item.status === "met")) {
    result.status = "insufficient_information";
  } else if (unknown.length > 0) {
    result.status = "needs_verification";
  } else if (verify.length > 0) {
    result.status = "needs_verification";
  } else if (req.requirements_status === "partial") {
    result.status = "potentially_eligible";
  } else if (req.requirements_status === "unknown") {
    result.status = "insufficient_information";
  } else if (req.confidence != null && req.confidence < 0.8) {
    result.status = "potentially_eligible";
  } else if (mandatory.some((item) => item.status === "met")) {
    result.status = "eligible";
  } else {
    result.status = "needs_verification";
  }

  const satisfied = mandatory.filter((item) => item.status === "met").length;
  const coverage = mandatory.length ? satisfied / mandatory.length : 0;
  const confidence = req.confidence ?? (req.requirements_status === "parsed" ? 1 : 0.5);
  result.score = Math.round(coverage * 70 + Math.max(0, Math.min(1, confidence)) * 30);
  if (result.status === "not_eligible") result.score = Math.min(result.score, 39);
  result.explanation = buildExplanation(result);

  return result;
}
