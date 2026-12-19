import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import {
  decryptApplicationCredentials,
  encryptApplicationCredentials,
} from "./application-secrets.server";

type ApplicationRow = Database["public"]["Tables"]["applications"]["Row"];
type ApplicationUpdate = Database["public"]["Tables"]["applications"]["Update"];
type ApplicationEventRow = Database["public"]["Tables"]["application_events"]["Row"];
type ApplicationSummaryField = Pick<
  ApplicationRow,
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
  | "updated_at"
>;

export type MyApplication = ApplicationSummaryField & {
  credentials: { userId?: string; password?: string } | null;
  jobs: { title: string | null; organization: string | null; circular_url: string | null } | null;
  application_events: Pick<ApplicationEventRow, "event_type" | "created_at">[] | null;
};
export type OperationsApplication = ApplicationSummaryField & {
  profile_snapshot: ApplicationRow["profile_snapshot"];
  jobs: {
    title: string | null;
    organization: string | null;
    source_url: string | null;
    circular_url: string | null;
  } | null;
};

const appDb = supabaseAdmin;

const applicationRow =
  "id,user_id,job_id,status,payment_status,post_code,fee_amount_paisa,external_user_id,applicant_copy_path,operations_note,gateway_correlation_id,created_at,updated_at";

async function requireAdmin(email?: string | null) {
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail || !email || email.trim().toLowerCase() !== adminEmail.trim().toLowerCase())
    throw new Error("Unauthorized");
}

export const createApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const { data: entitlement, error: entitlementError } = await appDb
      .from("application_entitlements")
      .select("status,valid_until")
      .eq("user_id", userId)
      .maybeSingle();
    if (entitlementError) throw new Error("Could not verify the application subscription.");
    if (
      !entitlement ||
      entitlement.status !== "active" ||
      (entitlement.valid_until && new Date(entitlement.valid_until) <= new Date())
    ) {
      throw new Error("An active ChakriFit application subscription is required.");
    }

    const [{ data: profile, error: profileError }, { data: job, error: jobError }] =
      await Promise.all([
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
    if (profileError || jobError)
      throw new Error("Could not load the profile or job details. Please retry.");
    if (!profile) throw new Error("Complete your profile before applying.");
    if (!job) throw new Error("Job not found.");
    if (!job.source_url && !job.circular_url)
      throw new Error("This job has no official application source yet.");
    if (job.deadline && new Date(`${job.deadline}T23:59:59+06:00`) < new Date())
      throw new Error("The application deadline has passed.");

    const { data: existing, error: existingError } = await appDb
      .from("applications")
      .select(applicationRow)
      .eq("user_id", userId)
      .eq("job_id", data.jobId)
      .maybeSingle();
    if (existingError) throw new Error("Could not check for an existing application.");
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
          "Application request received. ChakriFit operations must submit the Teletalk form; SMS fee payment starts after the User ID is recorded.",
      })
      .select(applicationRow)
      .single();
    if (error) {
      if (error.code === "23505") {
        const { data: duplicate } = await appDb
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
      .select(
        `${applicationRow},credentials_ciphertext,jobs(title,organization,circular_url),application_events(event_type,created_at)`,
      )
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as Array<
      ApplicationSummaryField & {
        credentials_ciphertext: string | null;
        jobs: {
          title: string | null;
          organization: string | null;
          circular_url: string | null;
        } | null;
        application_events: Pick<ApplicationEventRow, "event_type" | "created_at">[] | null;
      }
    >;
    return {
      applications: rows.map((application) => {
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
  .validator((input: unknown) => z.object({ applicationId: z.string().uuid() }).parse(input))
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
const operationsUpdateSchema = z.object({
  applicationId: z.string().uuid(),
  status: statusSchema.optional(),
  paymentStatus: z
    .enum([
      "not_started",
      "fee_request_processing",
      "fee_request_queued",
      "first_sms_sent",
      "processing_pin",
      "confirmation_sms_queued",
      "awaiting_confirmation",
      "paid",
      "failed",
    ])
    .optional(),
  postCode: z.string().trim().max(24).nullable().optional(),
  feeAmountPaisa: z.number().int().min(0).nullable().optional(),
  externalUserId: z.string().trim().max(80).nullable().optional(),
  password: z.string().max(200).nullable().optional(),
  applicantCopyPath: z.string().trim().max(500).nullable().optional(),
  operationsNote: z.string().trim().max(2000).nullable().optional(),
});

export type OperationsUpdateInput = z.infer<typeof operationsUpdateSchema>;

export const listOperationsApplications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actorEmail = typeof context.claims.email === "string" ? context.claims.email : null;
    await requireAdmin(actorEmail);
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
    return { applications: (data ?? []) as unknown as OperationsApplication[] };
  });

export const createApplicantCopyUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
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
    const actorEmail = typeof context.claims.email === "string" ? context.claims.email : null;
    await requireAdmin(actorEmail);
    const { data: application, error: applicationError } = await appDb
      .from("applications")
      .select("id,user_id")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (applicationError) throw new Error(applicationError.message);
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
  .validator((input: unknown) => operationsUpdateSchema.parse(input))
  .handler(async ({ data, context }) => {
    const actorEmail = typeof context.claims.email === "string" ? context.claims.email : null;
    const actorUserId = typeof context.claims.sub === "string" ? context.claims.sub : null;
    await requireAdmin(actorEmail);
    const { applicationId, ...updates } = data;
    const patch: ApplicationUpdate = { updated_at: new Date().toISOString() };
    const { data: before, error: beforeError } = await appDb
      .from("applications")
      .select("user_id,status,payment_status,external_user_id,post_code,gateway_correlation_id")
      .eq("id", applicationId)
      .maybeSingle();
    if (beforeError) throw new Error(beforeError.message);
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
    if (updates.applicantCopyPath !== undefined) {
      if (
        updates.applicantCopyPath &&
        !updates.applicantCopyPath.startsWith(`${before.user_id}/${applicationId}/`)
      ) {
        throw new Error("Applicant copy must belong to this application.");
      }
      patch.applicant_copy_path = updates.applicantCopyPath;
    }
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
        actor_user_id: actorUserId,
      },
    });
    if (eventError) throw new Error(eventError.message);
    if (
      updates.status === "submitted" &&
      ["not_started", "failed"].includes(before.payment_status) &&
      updates.externalUserId &&
      updates.postCode
    ) {
      const gatewayUrl =
        process.env.TEXTBEE_API_URL ?? "https://api.textbee.dev/api/v1/gateway/send-sms";
      const gatewayToken = process.env.TEXTBEE_API_KEY;
      const deviceId = process.env.TEXTBEE_DEVICE_ID;
      const simSlotIndex = process.env.TEXTBEE_SIM_SLOT_INDEX;
      if (!gatewayToken) {
        await appDb
          .from("applications")
          .update({
            status: "needs_operations",
            payment_status: "failed",
            operations_note:
              "Textbee API key is not configured; the Teletalk fee SMS was not sent.",
            updated_at: new Date().toISOString(),
          })
          .eq("id", applicationId);
        throw new Error(
          "Application was submitted, but Textbee is not configured to send its fee SMS.",
        );
      }
      {
        const paymentMessage = `${updates.postCode} ${updates.externalUserId}`;
        const { data: sendClaim, error: claimError } = await appDb
          .from("applications")
          .update({
            status: "awaiting_payment",
            payment_status: "fee_request_processing",
            updated_at: new Date().toISOString(),
          })
          .eq("id", applicationId)
          .in("payment_status", ["not_started", "failed"])
          .select("id")
          .maybeSingle();
        if (claimError?.code === "23505") {
          await appDb
            .from("applications")
            .update({
              status: "needs_operations",
              payment_status: "failed",
              operations_note:
                "Another Teletalk fee payment is active on the connected SIM. This application is waiting for that payment to finish.",
              updated_at: new Date().toISOString(),
            })
            .eq("id", applicationId);
          throw new Error(
            "Another Teletalk payment is already using the connected SIM. Retry this application after it finishes.",
          );
        }
        if (claimError) throw new Error("Could not claim the Teletalk fee SMS request.");
        if (!sendClaim) return { application, smsAlreadyStarted: true };
        let response: Response;
        try {
          response = await fetch(gatewayUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-api-key": gatewayToken,
              "Idempotency-Key": `chakri-application-${before.gateway_correlation_id}`,
            },
            body: JSON.stringify({
              recipients: ["16222"],
              message: paymentMessage,
              ...(deviceId ? { deviceId } : {}),
              ...(simSlotIndex !== undefined ? { simSlotIndex: Number(simSlotIndex) } : {}),
            }),
            signal: AbortSignal.timeout(10000),
          });
        } catch {
          await appDb
            .from("applications")
            .update({
              status: "awaiting_payment",
              payment_status: "fee_request_processing",
              operations_note:
                "Textbee timed out. The request may have reached the phone; check Textbee delivery status before retrying.",
              updated_at: new Date().toISOString(),
            })
            .eq("id", applicationId);
          throw new Error(
            "Application was submitted, but the SMS result is uncertain. Check Textbee delivery status before retrying.",
          );
        }
        if (!response.ok) {
          await appDb
            .from("applications")
            .update({
              status: "needs_operations",
              payment_status: "failed",
              operations_note: `Textbee could not queue the first Teletalk payment message (HTTP ${response.status}).`,
              updated_at: new Date().toISOString(),
            })
            .eq("id", applicationId);
          throw new Error(
            `Application was submitted, but Textbee rejected the fee SMS (${response.status}).`,
          );
        }
        const result = await response.json();
        const smsBatchId = result?.data?.smsBatchId;
        if (!smsBatchId) {
          await appDb
            .from("applications")
            .update({
              status: "awaiting_payment",
              payment_status: "fee_request_processing",
              operations_note:
                "Textbee accepted the request but returned no SMS batch ID. Check Textbee delivery status before retrying.",
              updated_at: new Date().toISOString(),
            })
            .eq("id", applicationId);
          throw new Error(
            "Textbee response could not be verified. Review this payment request in operations.",
          );
        }
        const { error: savedSmsError } = await appDb
          .from("applications")
          .update({
            status: "awaiting_payment",
            payment_status: "fee_request_queued",
            fee_request_sms_batch_id: smsBatchId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", applicationId);
        if (savedSmsError) {
          await appDb
            .from("applications")
            .update({
              status: "awaiting_payment",
              payment_status: "fee_request_processing",
              operations_note:
                "Textbee queued the fee SMS, but ChakriFit could not save its tracking ID. Check Textbee before retrying.",
              updated_at: new Date().toISOString(),
            })
            .eq("id", applicationId);
          throw new Error(
            "Textbee queued the fee SMS, but ChakriFit could not save its tracking state. Check Textbee before retrying.",
          );
        }
        await appDb.from("application_events").insert({
          application_id: applicationId,
          event_type: "fee_request_sms_sent",
          details: { correlation_id: before.gateway_correlation_id },
        });
        application.status = "awaiting_payment";
        application.payment_status = "fee_request_queued";
      }
    }
    return { application };
  });

export const grantApplicationEntitlement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        validUntil: z.string().datetime().nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const actorEmail = typeof context.claims.email === "string" ? context.claims.email : null;
    await requireAdmin(actorEmail);
    const { error } = await appDb.from("application_entitlements").upsert({
      user_id: data.userId,
      status: "active",
      valid_until: data.validUntil ?? null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { granted: true };
  });
