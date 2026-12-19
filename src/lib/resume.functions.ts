import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { parseResumeTextWithAi } from "./resume.server";
import { recomputeMatchesForUser } from "./matches.server";
import { SaveProfileSchema, type ParsedResumeData } from "./resume.schemas";

export type { ParsedResumeData };

export const parseResumeText = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ text: z.string().min(20).max(50000) }).parse(input))
  .handler(async ({ data, context }) => {
    const provider = process.env.RESUME_PARSER_PROVIDER?.trim().toLowerCase() || "rules";
    if (provider === "landmark" && process.env.LANDMARK_API_KEY?.trim()) {
      const { data: claimed, error } = await supabaseAdmin.rpc("claim_resume_parse_request", {
        p_user_id: context.userId,
      });
      if (error) throw new Error("Could not verify resume parsing availability. Please retry.");
      if (!claimed) {
        throw new Error(
          "You have reached the hourly resume parsing limit. You can still enter your details manually.",
        );
      }
    }
    return parseResumeTextWithAi(data.text);
  });

export const saveProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    SaveProfileSchema.extend({ recompute: z.boolean().optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const profilePayload = {
      user_id: userId,
      full_name: data.full_name ?? null,
      dob: data.dob || null,
      age: data.age ?? null,
      location: data.location ?? null,
      skills: data.skills ?? [],
      resume_path: data.resume_path ?? null,
      extracted_resume_text: data.extracted_resume_text ?? null,
      parsed_json: (data.parsed_json ?? null) as never,
    };

    const { data: upserted, error } = await supabase
      .from("profiles")
      .upsert(profilePayload, { onConflict: "user_id" })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    const profileId = upserted.id as string;

    const { error: deleteEducationError } = await supabase
      .from("education")
      .delete()
      .eq("profile_id", profileId);
    if (deleteEducationError) throw new Error(deleteEducationError.message);
    const { error: deleteExperienceError } = await supabase
      .from("experience")
      .delete()
      .eq("profile_id", profileId);
    if (deleteExperienceError) throw new Error(deleteExperienceError.message);

    if (data.education.length) {
      const rows = data.education.map((e) => ({ profile_id: profileId, ...e }));
      const { error: eErr } = await supabase.from("education").insert(rows);
      if (eErr) throw new Error(eErr.message);
    }
    if (data.experience.length) {
      const rows = data.experience.map((e) => ({ profile_id: profileId, ...e }));
      const { error: xErr } = await supabase.from("experience").insert(rows);
      if (xErr) throw new Error(xErr.message);
    }

    // Auto-recompute matches whenever the profile is saved (default behavior).
    let matchCount: number | null = null;
    if (data.recompute !== false) {
      try {
        const r = await recomputeMatchesForUser(userId);
        matchCount = r.count;
      } catch (e) {
        console.error("Auto-recompute failed", e);
      }
    }

    return { profileId, matchCount };
  });

export const getMyProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: profile } = await supabase
      .from("profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (!profile) return { profile: null, education: [], experience: [] };

    const [{ data: education }, { data: experience }] = await Promise.all([
      supabase
        .from("education")
        .select("*")
        .eq("profile_id", profile.id)
        .order("graduation_year", { ascending: false }),
      supabase.from("experience").select("*").eq("profile_id", profile.id),
    ]);

    return { profile, education: education ?? [], experience: experience ?? [] };
  });

export const deleteResume = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, resume_path")
      .eq("user_id", userId)
      .maybeSingle();
    if (profile?.resume_path) {
      const { error: storageError } = await supabaseAdmin.storage
        .from("resumes")
        .remove([profile.resume_path]);
      if (storageError) throw new Error(storageError.message);
    }
    if (profile) {
      const { error: updateError } = await supabase
        .from("profiles")
        .update({ resume_path: null, extracted_resume_text: null })
        .eq("id", profile.id);
      if (updateError) throw new Error(updateError.message);
    }
    return { ok: true };
  });

export const deleteAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, resume_path")
      .eq("user_id", userId)
      .maybeSingle();
    if (profileError) throw new Error(profileError.message);

    if (profile?.resume_path) {
      const { error: storageError } = await supabaseAdmin.storage
        .from("resumes")
        .remove([profile.resume_path]);
      if (storageError) throw new Error(storageError.message);
    }

    const { data: applications, error: applicationsError } = await supabaseAdmin
      .from("applications")
      .select("applicant_copy_path")
      .eq("user_id", userId);
    if (applicationsError) throw new Error(applicationsError.message);

    const applicantCopies = (applications ?? [])
      .map((application) => application.applicant_copy_path)
      .filter((path): path is string => Boolean(path));
    if (applicantCopies.length) {
      const { error: copyDeleteError } = await supabaseAdmin.storage
        .from("applicant-copies")
        .remove(applicantCopies);
      if (copyDeleteError) throw new Error(copyDeleteError.message);
    }

    if (profile) {
      const profileChildren = await Promise.all([
        supabaseAdmin.from("education").delete().eq("profile_id", profile.id),
        supabaseAdmin.from("experience").delete().eq("profile_id", profile.id),
      ]);
      const childError = profileChildren.find((result) => result.error)?.error;
      if (childError) throw new Error(childError.message);
    }

    const cleanup = await Promise.all([
      supabaseAdmin.from("matches").delete().eq("user_id", userId),
      supabaseAdmin.from("saved_jobs").delete().eq("user_id", userId),
      supabaseAdmin.from("job_parse_requests").delete().eq("requested_by", userId),
      supabaseAdmin.from("application_entitlements").delete().eq("user_id", userId),
      supabaseAdmin.from("applications").delete().eq("user_id", userId),
      supabaseAdmin.from("profiles").delete().eq("user_id", userId),
    ]);
    const cleanupError = cleanup.find((result) => result.error)?.error;
    if (cleanupError) throw new Error(cleanupError.message);

    const { error: authDeleteError } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (authDeleteError) throw new Error(authDeleteError.message);
    return { ok: true };
  });
