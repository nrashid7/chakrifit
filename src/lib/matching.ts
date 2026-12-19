// Pure deterministic eligibility scoring.
// Inputs are loose objects; everything is best-effort.

export type ParsedProfile = {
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
  requirements_status?: "parsed" | "partial" | "unknown" | null;
  max_age?: number | null;
  min_age?: number | null;
  required_degrees?: string[]; // e.g. ["bachelor","master"]
  required_subjects?: string[]; // e.g. ["civil engineering"]
  min_experience_years?: number | null;
  preferred_skills?: string[];
};

export type MatchResult = {
  score: number;
  status: "eligible" | "partial" | "not_eligible";
  reasons: { positives: string[]; negatives: string[] };
};

const DEGREE_PATTERNS: Array<{ pattern: RegExp; rank: number }> = [
  { pattern: /\b(phd|doctorate|doctoral)\b/i, rank: 6 },
  { pattern: /\b(master|masters|msc|m sc|ma|m a|mba|m b a|mss|m com)\b/i, rank: 5 },
  {
    pattern: /\b(bachelor|bachelors|bsc|b sc|ba|b a|bba|beng|b eng|bss|b com|undergraduate)\b/i,
    rank: 4,
  },
  { pattern: /\b(diploma|associate)\b/i, rank: 3 },
  { pattern: /\b(hsc|higher secondary|intermediate)\b/i, rank: 2 },
  { pattern: /\b(ssc|secondary school certificate|secondary)\b/i, rank: 1 },
];

function normalize(s?: string | null): string {
  return (s ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function degreeRank(degree?: string): number {
  const normalized = normalize(degree);
  if (!normalized) return 0;
  for (const { pattern, rank } of DEGREE_PATTERNS) {
    if (pattern.test(normalized)) return rank;
  }
  return 0;
}

function totalExperienceYears(profile: ParsedProfile): number {
  return (profile.experience ?? []).reduce((sum, e) => sum + (Number(e.years) || 0), 0);
}

export function computeMatch(profile: ParsedProfile, req: JobRequirements): MatchResult {
  const positives: string[] = [];
  const negatives: string[] = [];
  let score = 0;
  let hardFail = false;

  if (req.requirements_status && req.requirements_status !== "parsed") {
    return {
      score: 0,
      status: "partial",
      reasons: {
        positives: [],
        negatives: [
          req.requirements_status === "partial"
            ? "Only part of the requirements could be confirmed. Open the official circular to verify eligibility."
            : "Requirements have not been parsed yet. Open the official circular to verify eligibility.",
        ],
      },
    };
  }

  const hasUsableRequirements =
    req.max_age != null ||
    req.min_age != null ||
    (req.required_degrees ?? []).length > 0 ||
    (req.required_subjects ?? []).length > 0 ||
    req.min_experience_years != null ||
    (req.preferred_skills ?? []).length > 0;

  if (!hasUsableRequirements) {
    return {
      score: 0,
      status: "partial",
      reasons: {
        positives: [],
        negatives: [
          "Requirements have not been parsed yet. Open the official circular to verify eligibility.",
        ],
      },
    };
  }

  // Age alone cannot establish that a candidate meets a post's education or
  // experience requirements. Keep those circulars in the review-only state.
  const hasSubstantiveRequirements =
    (req.required_degrees ?? []).length > 0 ||
    (req.required_subjects ?? []).length > 0 ||
    req.min_experience_years != null ||
    (req.preferred_skills ?? []).length > 0;
  if (!hasSubstantiveRequirements) {
    return {
      score: 0,
      status: "partial",
      reasons: {
        positives: [],
        negatives: [
          "Only age information was parsed. Open the official circular to verify education and experience requirements.",
        ],
      },
    };
  }

  // Age (20)
  if ((req.min_age != null || req.max_age != null) && profile.age != null) {
    const belowMinimum = req.min_age != null && profile.age < req.min_age;
    const aboveMaximum = req.max_age != null && profile.age > req.max_age;
    if (!belowMinimum && !aboveMaximum) {
      score += 20;
      if (req.min_age != null && req.max_age != null) {
        positives.push(
          `Your age (${profile.age}) is within the allowed range of ${req.min_age} to ${req.max_age}`,
        );
      } else if (req.max_age != null) {
        positives.push(`Your age (${profile.age}) is within the maximum age of ${req.max_age}`);
      } else {
        positives.push(`Your age (${profile.age}) meets the minimum age of ${req.min_age}`);
      }
    } else {
      if (belowMinimum) {
        negatives.push(`Minimum age is ${req.min_age}; you are ${profile.age}`);
      }
      if (aboveMaximum) {
        negatives.push(`Maximum age is ${req.max_age}; you are ${profile.age}`);
      }
      hardFail = true;
    }
  } else {
    score += 12;
  }

  // Degree (35)
  const userMaxRank = Math.max(0, ...(profile.education ?? []).map((e) => degreeRank(e.degree)));
  const reqRanks = (req.required_degrees ?? []).map((d) => degreeRank(d));
  const requiredMin = reqRanks.length ? Math.min(...reqRanks) : 0;
  if (requiredMin === 0) {
    score += 25;
  } else if (userMaxRank >= requiredMin) {
    score += 35;
    positives.push(`Your education level meets the required ${req.required_degrees?.join(" / ")}`);
  } else {
    negatives.push(
      `Requires ${req.required_degrees?.join(" / ")}, your highest is ${userMaxRank ? "lower" : "missing"}`,
    );
    hardFail = true;
  }

  // Subject (20)
  const reqSubjects = (req.required_subjects ?? []).map(normalize).filter(Boolean);
  const userSubjects = (profile.education ?? []).map((e) => normalize(e.subject)).filter(Boolean);
  if (reqSubjects.length === 0) {
    score += 15;
  } else {
    const hit = reqSubjects.find((required) =>
      userSubjects.some(
        (subject) =>
          subject === required ||
          (required.length >= 3 && subject.includes(required)) ||
          (subject.length >= 3 && required.includes(subject)),
      ),
    );
    if (hit) {
      score += 20;
      positives.push(`Your subject (${hit}) matches the requirement`);
    } else {
      negatives.push(`Required subject: ${req.required_subjects?.join(", ")}`);
      hardFail = true;
    }
  }

  // Experience (15)
  const userYears = totalExperienceYears(profile);
  if (req.min_experience_years == null || req.min_experience_years === 0) {
    score += 15;
    if (req.min_experience_years === 0) positives.push("No prior experience required");
  } else if (userYears >= req.min_experience_years) {
    score += 15;
    positives.push(
      `You have ${userYears} years of experience (requires ${req.min_experience_years})`,
    );
  } else {
    negatives.push(`Requires ${req.min_experience_years} years experience; you have ${userYears}`);
    hardFail = true;
  }

  // Skills (10)
  const reqSkills = (req.preferred_skills ?? []).map(normalize).filter(Boolean);
  const userSkills = (profile.skills ?? []).map(normalize).filter(Boolean);
  if (reqSkills.length === 0) {
    score += 6;
  } else {
    const matched = reqSkills.filter((skill) =>
      userSkills.some(
        (userSkill) =>
          userSkill === skill ||
          (skill.length >= 3 && userSkill.includes(skill)) ||
          (userSkill.length >= 3 && skill.includes(userSkill)),
      ),
    );
    const ratio = matched.length / reqSkills.length;
    score += Math.round(ratio * 10);
    if (matched.length) positives.push(`Matching skills: ${matched.join(", ")}`);
    else
      negatives.push(
        `No matching preferred skills were found (${req.preferred_skills?.join(", ")})`,
      );
  }

  if (hardFail) score = Math.min(score, 39);

  let status: MatchResult["status"];
  if (score >= 70 && !hardFail) status = "eligible";
  else if (score >= 40 && !hardFail) status = "partial";
  else status = "not_eligible";

  return { score: Math.max(0, Math.min(100, score)), status, reasons: { positives, negatives } };
}
