import { computeMatch, type JobRequirements, type ParsedProfile } from "./matching";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

type JobRow = {
  id: string;
  title?: string;
  organization?: string | null;
  age_limit: unknown;
  education_requirements: unknown;
  experience_requirements: unknown;
  parsed_json: unknown;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function jobToRequirements(job: JobRow): JobRequirements {
  const age = asRecord(job.age_limit);
  const education = asRecord(job.education_requirements);
  const experience = asRecord(job.experience_requirements);
  const parsedJson = asRecord(job.parsed_json);
  const llm = asRecord(parsedJson.llm);
  const rawStatus = stringOrNull(parsedJson.requirements_status);
  const requirementsStatus =
    rawStatus === "parsed" || rawStatus === "partial" || rawStatus === "unknown"
      ? rawStatus
      : "unknown";

  return {
    requirements_status: requirementsStatus,
    confidence: numberOrNull(llm.confidence_score) ?? numberOrNull(llm.post_match_confidence),
    max_age: numberOrNull(age.max_age),
    min_age: numberOrNull(age.min_age),
    age_cutoff_date: stringOrNull(llm.age_cutoff_date),
    age_relaxation: stringOrNull(llm.age_relaxation),
    required_degrees: stringArray(education.required_degrees),
    required_subjects: stringArray(education.required_subjects),
    minimum_gpa_or_class: stringOrNull(llm.minimum_gpa_or_class),
    education_notes: stringOrNull(llm.education_notes),
    min_experience_years: numberOrNull(experience.min_experience_years),
    preferred_skills: stringArray(experience.preferred_skills),
    district_restrictions: stringOrNull(llm.district_restrictions),
    gender_restrictions: stringOrNull(llm.gender_restrictions),
    quota_info: stringOrNull(llm.quota_info),
    special_conditions: stringArray(llm.special_conditions),
  };
}

export function buildMatchRows({
  userId,
  profile,
  education,
  experience,
  jobs,
}: {
  userId: string;
  profile: {
    dob?: string | null;
    age: number | null;
    location: string | null;
    skills: string[] | null;
  };
  education: Array<{
    degree: string | null;
    subject: string | null;
    institution: string | null;
    graduation_year: number | null;
  }>;
  experience: Array<{
    title: string | null;
    company: string | null;
    years: number | string | null;
  }>;
  jobs: JobRow[];
}) {
  const parsedProfile: ParsedProfile = {
    dob: profile.dob ?? undefined,
    age: profile.age,
    location: profile.location ?? undefined,
    skills: profile.skills ?? [],
    education: education.map((item) => ({
      degree: item.degree ?? undefined,
      subject: item.subject ?? undefined,
      institution: item.institution ?? undefined,
      graduation_year: item.graduation_year ?? undefined,
    })),
    experience: experience.map((item) => ({
      title: item.title ?? undefined,
      company: item.company ?? undefined,
      years: Number(item.years) || 0,
    })),
  };

  return jobs.map((job) => {
    const result = computeMatch(parsedProfile, jobToRequirements(job));
    return {
      user_id: userId,
      job_id: job.id,
      score: result.score,
      eligibility_status: result.status,
      reasons: result.reasons,
      requirements: result.requirements,
      explanation: result.explanation,
      _job_title: job.title ?? "Position",
      _job_org: job.organization ?? null,
    };
  });
}

export function explainEligibilityMatch({
  status,
  positives,
  negatives,
  missing,
  verification,
}: {
  status: string;
  positives: string[];
  negatives: string[];
  missing: string[];
  verification: string[];
}) {
  const summary =
    status === "eligible"
      ? "The available official requirements appear to be met."
      : status === "potentially_eligible"
        ? "You appear to meet the known requirements, but the circular data is incomplete."
        : status === "needs_verification"
          ? "Some requirements need manual verification before you can rely on this match."
          : status === "not_eligible"
            ? "At least one mandatory requirement does not match your profile."
            : "There is not enough information to assess this match reliably.";

  const lines = [summary];
  if (positives.length) lines.push(`Met: ${positives[0]}`);
  if (negatives.length) lines.push(`Not met: ${negatives[0]}`);
  if (missing.length) lines.push(`Missing profile or circular data: ${missing[0]}`);
  if (verification.length) lines.push(`Verify: ${verification[0]}`);
  return lines.join("\n");
}

/**
 * Recompute matches for a user. Wipes existing rows, scores all jobs,
 * generates AI explanations up-front, and inserts in chunks.
 * Uses supabaseAdmin so it can be called from any authenticated server fn.
 */
export async function recomputeMatchesForUser(userId: string) {
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (!profile) return { count: 0 };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  function isActive(deadline: unknown): boolean {
    if (!deadline) return true;
    const d = new Date(String(deadline));
    if (isNaN(d.getTime())) return true;
    return d.getTime() >= today.getTime();
  }

  const [{ data: education }, { data: experience }, { data: allJobs }] = await Promise.all([
    supabaseAdmin.from("education").select("*").eq("profile_id", profile.id),
    supabaseAdmin.from("experience").select("*").eq("profile_id", profile.id),
    supabaseAdmin.from("jobs").select("*"),
  ]);
  const jobs = (allJobs ?? []).filter((j) => isActive((j as { deadline?: string }).deadline));

  const rows = buildMatchRows({
    userId,
    profile,
    education: education ?? [],
    experience: experience ?? [],
    jobs,
  });

  // Strip helper-only fields before insert
  const insertRows = rows.map(({ _job_title, _job_org, ...row }) => row);

  await supabaseAdmin.from("matches").delete().eq("user_id", userId);
  if (insertRows.length === 0) return { count: 0 };

  const CHUNK = 100;
  for (let i = 0; i < insertRows.length; i += CHUNK) {
    const slice = insertRows.slice(i, i + CHUNK);
    const { error } = await supabaseAdmin.from("matches").insert(slice);
    if (error) throw new Error(error.message);
  }
  return { count: insertRows.length };
}
