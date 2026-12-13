import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json, Tables, TablesUpdate } from "@/integrations/supabase/types";
import {
  decryptApplicationCredentials,
  encryptApplicationCredentials,
} from "./application-secrets.server";

const appDb = supabaseAdmin;

const applicationRow =
  "id,user_id,job_id,status,payment_status,post_code,fee_amount_paisa,external_user_id,applicant_copy_path,operations_note,gateway_correlation_id,created_at,updated_at" as const;

export type UserApplication = Pick<
  Tables<"applications">,
  | "id"
  | "job_id"
  | "status"
  | "payment_status"
  | "external_user_id"
  | "fee_amount_paisa"
  | "operations_note"
  | "applicant_copy_path"
  | "created_at"
> & {
  credentials: { userId?: string | null; password?: string | null } | null;
  jobs: Pick<Tables<"jobs">, "title" | "organization" | "circular_url"> | null;
};

export type OperationsApplication = Pick<
  Tables<"applications">,
  | "id"
  | "user_id"
  | "job_id"
  | "status"
  | "payment_status"
  | "post_code"
  | "fee_amount_paisa"
  | "external_user_id"
  | "applicant_copy_path"
  | "operations_note"
  | "gateway_correlation_id"
  | "created_at"
> & {
  profile_snapshot: Json;
  jobs: Pick<Tables<"jobs">, "title" | "organization" | "source_url" | "circular_url"> | null;
};

async function requireAdmin(email?: string | null) {
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail || email !== adminEmail) throw new Error("Unauthorized");
}

export const createApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const { data: entitlement } = await appDb
      .from("application_entitlements")
      .select("status,valid_until")
      .eq("user_id", userId)
      .maybeSingle();
    if (
      !entitlement ||
      entitlement.status !== "active" ||
      (entitlement.valid_until && new Date(entitlement.valid_until) <= new Date())
    ) {
      throw new Error("An active ChakriFit application subscription is required.");
    }

    const [{ data: profile }, { data: job }] = await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("full_name,dob,age,location,parsed_json,resume_path,skills")
        .eq("user_id", userId)
        .maybeSingle(),
      supabaseAdmin
        .from("jobs")
        .select("id,title,organization,source_url,circular_url,parsed_json,deadline")
        .eq("id", data.jobId)
        .maybeSingle(),
    ]);
    if (!profile) throw new Error("Complete your profile before applying.");
    if (!job) throw new Error("Job not found.");
    if (!job.source_url && !job.circular_url)
      throw new Error("This job has no official application source yet.");
    if (job.deadline && new Date(`${job.deadline}T23:59:59`) < new Date())
      throw new Error("The application deadline has passed.");

    const { data: existing } = await appDb
      .from("applications")
      .select(applicationRow)
      .eq("user_id", userId)
      .eq("job_id", data.jobId)
      .maybeSingle();
    if (existing) return { application: existing, alreadyExists: true };

    const profileSnapshot = {
      full_name: profile.full_name,
      dob: profile.dob,
      age: profile.age,
      location: profile.location,
      parsed_json: profile.parsed_json,
      resume_path: profile.resume_path,
      skills: profile.skills,
    };
    const { data: application, error } = await appDb
      .from("applications")
      .insert({
        user_id: userId,
        job_id: data.jobId,
        status: "queued",
        profile_snapshot: profileSnapshot,
        operations_note:
          "Queued for ChakriFit review. Form submission and fee payment require configured Teletalk integrations.",
      })
      .select(applicationRow)
      .single();
    if (error) {
      if (error.code === "23505") {
        const { data: duplicate } = await supabaseAdmin
          .from("applications")
          .select(applicationRow)
          .eq("user_id", userId)
          .eq("job_id", data.jobId)
          .single();
        return { application: duplicate, alreadyExists: true };
      }
      throw new Error(error.message);
    }
    await appDb.from("application_events").insert({
      application_id: application.id,
      event_type: "application_requested",
      details: { job_title: job.title },
    });
    return { application, alreadyExists: false };
  });

export const listMyApplications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await appDb
      .from("applications")
      .select(`${applicationRow},credentials_ciphertext,jobs(title,organization,circular_url)`)
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return {
      applications: (data ?? []).map((application) => {
        const { credentials_ciphertext, ...publicApplication } = application;
        return {
          ...publicApplication,
          credentials: decryptApplicationCredentials(credentials_ciphertext),
        };
      }),
    };
  });

export const getApplicantCopyUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ applicationId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: app } = await appDb
      .from("applications")
      .select("applicant_copy_path")
      .eq("id", data.applicationId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!app?.applicant_copy_path) throw new Error("Applicant copy is not available yet.");
    const { data: signed, error } = await supabaseAdmin.storage
      .from("applicant-copies")
      .createSignedUrl(app.applicant_copy_path, 60);
    if (error) throw new Error(error.message);
    return { url: signed.signedUrl };
  });

const statusSchema = z.enum([
  "queued",
  "needs_operations",
  "submitting",
  "submitted",
  "awaiting_payment",
  "confirmed",
  "failed",
  "cancelled",
]);
export type ApplicationStatus = z.infer<typeof statusSchema>;
const paymentStatusSchema = z.enum([
  "not_started",
  "first_sms_sent",
  "processing_pin",
  "awaiting_confirmation",
  "paid",
  "failed",
]);
export type ApplicationPaymentStatus = z.infer<typeof paymentStatusSchema>;
const operationsUpdateSchema = z.object({
  applicationId: z.string().uuid(),
  status: statusSchema.optional(),
  paymentStatus: paymentStatusSchema.optional(),
  postCode: z.string().trim().max(24).nullable().optional(),
  feeAmountPaisa: z.number().int().min(0).nullable().optional(),
  externalUserId: z.string().trim().max(80).nullable().optional(),
  password: z.string().max(200).nullable().optional(),
  applicantCopyPath: z.string().trim().max(500).nullable().optional(),
  operationsNote: z.string().trim().max(2000).nullable().optional(),
});
export type UpdateApplicationOperationsInput = z.infer<typeof operationsUpdateSchema>;

export const listOperationsApplications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: user } = await context.supabase.auth.getUser();
    await requireAdmin(user.user?.email);
    const { data, error } = await appDb
      .from("applications")
      .select(`${applicationRow},profile_snapshot,jobs(title,organization,source_url,circular_url)`)
      .order("created_at", { ascending: true })
      .in("status", [
        "queued",
        "needs_operations",
        "submitting",
        "submitted",
        "awaiting_payment",
        "failed",
      ]);
    if (error) throw new Error(error.message);
    return { applications: data ?? [] };
  });

export const createApplicantCopyUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        applicationId: z.string().uuid(),
        filename: z
          .string()
          .trim()
          .max(150)
          .regex(/^[\w.-]+\.pdf$/i),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: user } = await context.supabase.auth.getUser();
    await requireAdmin(user.user?.email);
    const { data: application } = await appDb
      .from("applications")
      .select("id,user_id")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (!application) throw new Error("Application not found.");
    const safeFilename = data.filename.replace(/[^\w.-]/g, "_");
    const path = `${application.user_id}/${application.id}/${crypto.randomUUID()}-${safeFilename}`;
    const { data: signed, error } = await supabaseAdmin.storage
      .from("applicant-copies")
      .createSignedUploadUrl(path);
    if (error) throw new Error(error.message);
    return { path, token: signed.token };
  });

export const updateApplicationOperations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => operationsUpdateSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: user } = await context.supabase.auth.getUser();
    await requireAdmin(user.user?.email);
    const { applicationId, ...updates } = data;
    const patch: TablesUpdate<"applications"> = { updated_at: new Date().toISOString() };
    const { data: before } = await appDb
      .from("applications")
      .select("status,payment_status,external_user_id,post_code,gateway_correlation_id")
      .eq("id", applicationId)
      .maybeSingle();
    if (!before) throw new Error("Application not found.");
    if (updates.status !== undefined) patch.status = updates.status;
    if (updates.paymentStatus !== undefined) patch.payment_status = updates.paymentStatus;
    if (updates.postCode !== undefined) patch.post_code = updates.postCode;
    if (updates.feeAmountPaisa !== undefined) patch.fee_amount_paisa = updates.feeAmountPaisa;
    if (updates.externalUserId !== undefined) patch.external_user_id = updates.externalUserId;
    if (updates.externalUserId !== undefined || updates.password !== undefined) {
      const { data: current } = await appDb
        .from("applications")
        .select("external_user_id,credentials_ciphertext")
        .eq("id", applicationId)
        .maybeSingle();
      if (!current) throw new Error("Application not found.");
      const oldCredentials = decryptApplicationCredentials(current.credentials_ciphertext);
      patch.credentials_ciphertext = encryptApplicationCredentials({
        userId:
          updates.externalUserId === undefined
            ? (oldCredentials?.userId ?? current.external_user_id)
            : updates.externalUserId,
        password: updates.password === undefined ? oldCredentials?.password : updates.password,
      });
    }
    if (updates.applicantCopyPath !== undefined)
      patch.applicant_copy_path = updates.applicantCopyPath;
    if (updates.operationsNote !== undefined) patch.operations_note = updates.operationsNote;
    const { data: application, error } = await appDb
      .from("applications")
      .update(patch)
      .eq("id", applicationId)
      .select(applicationRow)
      .single();
    if (error) throw new Error(error.message);
    const { error: eventError } = await appDb.from("application_events").insert({
      application_id: applicationId,
      event_type: "operations_updated",
      details: {
        status: updates.status,
        payment_status: updates.paymentStatus,
        note: updates.operationsNote ?? null,
        actor_user_id: user.user?.id,
      },
    });
    if (eventError) throw new Error(eventError.message);
    if (
      updates.status === "submitted" &&
      before.status !== "submitted" &&
      updates.externalUserId &&
      updates.postCode
    ) {
      const gatewayUrl = process.env.TELETALK_GATEWAY_URL;
      const gatewayToken = process.env.TELETALK_GATEWAY_TOKEN;
      const simNumber = process.env.TELETALK_SIM_NUMBER;
      if (gatewayUrl && gatewayToken && simNumber) {
        const response = await fetch(gatewayUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${gatewayToken}` },
          body: JSON.stringify({
            to: "16222",
            from: simNumber,
            message: `${updates.postCode} ${updates.externalUserId}`,
            correlation_id: before.gateway_correlation_id,
            application_id: applicationId,
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok)
          throw new Error(
            `Application submitted, but SMS gateway rejected the first payment message (${response.status}).`,
          );
        await appDb
          .from("applications")
          .update({
            status: "awaiting_payment",
            payment_status: "first_sms_sent",
            updated_at: new Date().toISOString(),
          })
          .eq("id", applicationId);
        await appDb.from("application_events").insert({
          application_id: applicationId,
          event_type: "fee_request_sms_sent",
          details: { correlation_id: before.gateway_correlation_id },
        });
        application.status = "awaiting_payment";
        application.payment_status = "first_sms_sent";
      }
    }
    return { application };
  });

export const grantApplicationEntitlement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        validUntil: z.string().datetime().nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: user } = await context.supabase.auth.getUser();
    await requireAdmin(user.user?.email);
    const { error } = await appDb.from("application_entitlements").upsert({
      user_id: data.userId,
      status: "active",
      valid_until: data.validUntil ?? null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { granted: true };
  });

export const sendApplicationSms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        applicationId: z.string().uuid(),
        message: z.string().trim().min(1).max(160),
        phoneNumber: z.string().regex(/^\+?[0-9]{8,15}$/),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: user } = await context.supabase.auth.getUser();
    await requireAdmin(user.user?.email);
    const gatewayUrl = process.env.TELETALK_GATEWAY_URL;
    const gatewayToken = process.env.TELETALK_GATEWAY_TOKEN;
    if (!gatewayUrl || !gatewayToken) throw new Error("Teletalk SMS gateway is not configured.");
    const { data: app } = await appDb
      .from("applications")
      .select("gateway_correlation_id,post_code,external_user_id")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (!app) throw new Error("Application not found.");
    const response = await fetch(gatewayUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${gatewayToken}` },
      body: JSON.stringify({
        to: data.phoneNumber,
        message: data.message,
        correlation_id: app.gateway_correlation_id,
        application_id: data.applicationId,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`SMS gateway rejected request (${response.status}).`);
    await appDb.from("application_events").insert({
      application_id: data.applicationId,
      event_type: "sms_dispatched",
      details: { correlation_id: app.gateway_correlation_id, message_type: "operator_initiated" },
    });
    return { sent: true, correlationId: app.gateway_correlation_id };
  });
