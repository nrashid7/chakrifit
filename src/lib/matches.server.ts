import { computeMatch, type JobRequirements, type ParsedProfile } from "./matching";
import { calculateAgeFromDob } from "./landmark";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

type JobRow = {
  id: string;
  title?: string;
  organization?: string | null;
  age_limit: unknown;
  education_requirements: unknown;
  experience_requirements: unknown;
  parsed_json?: unknown;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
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
  const rawRequirementsStatus = parsedJson.requirements_status;
  const requirements_status =
    rawRequirementsStatus === "parsed" ||
    rawRequirementsStatus === "partial" ||
    rawRequirementsStatus === "unknown"
      ? rawRequirementsStatus
      : "unknown";

  return {
    requirements_status,
    max_age: numberOrNull(age.max_age),
    min_age: numberOrNull(age.min_age),
    required_degrees: stringArray(education.required_degrees),
    required_subjects: stringArray(education.required_subjects),
    min_experience_years: numberOrNull(experience.min_experience_years),
    preferred_skills: stringArray(experience.preferred_skills),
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
    age: number | null;
    dob?: string | null;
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
    age: calculateAgeFromDob(profile.dob) ?? profile.age,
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
      explanation: formatEligibilityExplanation({
        status: result.status,
        score: result.score,
        positives: result.reasons.positives,
        negatives: result.reasons.negatives,
      }),
      _job_title: job.title ?? "Position",
      _job_org: job.organization ?? null,
    };
  });
}

export function formatEligibilityExplanation({
  status,
  score,
  positives,
  negatives,
}: {
  status: string;
  score: number;
  positives: string[];
  negatives: string[];
}) {
  const lines = [`Estimated fit: ${score}/100 (${status.replaceAll("_", " ")}).`];
  if (positives.length) {
    lines.push("", "Strengths:", ...positives.map((item) => `- ${item}`));
  }
  if (negatives.length) {
    lines.push("", "Check before applying:", ...negatives.map((item) => `- ${item}`));
  }
  lines.push("", "Always verify the official circular before applying.");
  return lines.join("\n");
}

export async function explainEligibilityMatch({
  status,
  score,
  positives,
  negatives,
}: {
  status: string;
  score: number;
  positives: string[];
  negatives: string[];
}) {
  return formatEligibilityExplanation({ status, score, positives, negatives });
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
