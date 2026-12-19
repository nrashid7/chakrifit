import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  asRecord,
  buildJobDescription,
  enrichmentMethod,
  numberOrNull,
  parseCircularPdf,
  requirementsStatus,
  stringArray,
  stringOrNull,
} from "./jobs.server";

type JobForReparse = {
  id: string;
  title: string;
  organization: string | null;
  circular_url: string | null;
  parsed_json: unknown;
  age_limit: unknown;
};

export const reparsePdf = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const userId = typeof context.claims.sub === "string" ? context.claims.sub : undefined;
    if (!userId) throw new Error("Sign in to parse this circular.");

    const { data: job, error } = await supabaseAdmin
      .from("jobs")
      .select("*")
      .eq("id", data.jobId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!job) throw new Error("Job not found");

    const row = job as JobForReparse;
    const parsedJson = asRecord(row.parsed_json);
    if (parsedJson.requirements_status === "parsed") {
      throw new Error("This circular already has parsed requirements.");
    }
    const api = asRecord(parsedJson.api);
    const apiDetail = asRecord(api.detail);
    const pdfUrl = stringOrNull(parsedJson.circular_pdf_url) ?? row.circular_url;
    if (!pdfUrl) throw new Error("No circular PDF found.");
    const { data: claimed, error: claimError } = await supabaseAdmin.rpc(
      "claim_job_parse_request",
      { p_job_id: row.id, p_user_id: userId },
    );
    if (claimError) throw new Error(claimError.message);
    if (!claimed) throw new Error("This circular was just queued. Please try again in an hour.");

    let parsed: Awaited<ReturnType<typeof parseCircularPdf>>;
    try {
      parsed = await parseCircularPdf(pdfUrl, {
        jobId: row.id,
        jobTitle: row.title,
        organization: row.organization,
        advertisementNo: stringOrNull(apiDetail.advertisement_no),
        vacancy: stringOrNull(apiDetail.vacancy),
        deadline: stringOrNull(apiDetail.deadline_date),
      });
    } catch (parseError) {
      await supabaseAdmin
        .from("jobs")
        .update({
          parsed_json: {
            ...parsedJson,
            last_parse_attempt_at: new Date().toISOString(),
            enrichment_error:
              parseError instanceof Error ? parseError.message : "Circular parsing failed",
          },
        })
        .eq("id", row.id);
      throw parseError;
    }
    const status = requirementsStatus(parsed);
    const existingAge = asRecord(row.age_limit);
    const ageLimit = {
      min_age:
        numberOrNull(apiDetail.min_age) ?? parsed?.min_age ?? numberOrNull(existingAge.min_age),
      max_age:
        numberOrNull(apiDetail.max_age) ?? parsed?.max_age ?? numberOrNull(existingAge.max_age),
    };

    const nextParsedJson = {
      ...parsedJson,
      llm: parsed,
      circular_pdf_url: pdfUrl,
      ocr_text_excerpt: parsed?.ocr_text_excerpt ?? null,
      requirements_status: status,
      enrichment_method: enrichmentMethod(parsed, status),
      enrichment_error: parsed ? null : "Circular extraction did not find usable requirements",
      last_parse_attempt_at: new Date().toISOString(),
      strategy_used:
        parsed?.extraction_provider === "landmark"
          ? "teletalk_api_landmark"
          : parsed?.extraction_provider === "mistral"
            ? "teletalk_api_mistral"
            : parsed?.text_source === "firecrawl"
              ? "teletalk_api_pdfjs_firecrawl_rules"
              : "teletalk_api_pdfjs_rules",
    };

    const { error: updateError } = await supabaseAdmin
      .from("jobs")
      .update({
        education_requirements: {
          required_degrees: parsed?.required_degrees ?? [],
          required_subjects: parsed?.required_subjects ?? [],
        },
        experience_requirements: {
          min_experience_years: parsed?.min_experience_years ?? null,
          preferred_skills: parsed?.preferred_skills ?? [],
        },
        age_limit: ageLimit,
        salary: parsed?.salary_scale ?? stringOrNull((job as { salary?: unknown }).salary),
        description: buildJobDescription({
          advertisementNo: stringOrNull(apiDetail.advertisement_no),
          parsed,
          apiVacancy: stringOrNull(apiDetail.vacancy),
        }),
        parsed_json: nextParsedJson,
      })
      .eq("id", row.id);
    if (updateError) throw new Error(updateError.message);

    return {
      ok: true,
      requirements_status: status,
      documents_required: stringArray(parsed?.documents_required),
      special_conditions: stringArray(parsed?.special_conditions),
    };
  });
