import { createClient } from "https://esm.sh/@supabase/supabase-js@2.106.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-textbee-signature, x-textbee-timestamp",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function readBodyLimited(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function verifyTextbeeSignature(rawBody: Uint8Array, header: string | null, secret: string) {
  if (!header) return false;
  const values: Record<string, string> = {};
  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    values[part.slice(0, separator).trim()] = part.slice(separator + 1).trim();
  }
  const timestamp = values.t;
  const signature = values.v1;
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const prefix = new TextEncoder().encode(`${timestamp}.`);
  const signedBytes = new Uint8Array(prefix.length + rawBody.length);
  signedBytes.set(prefix);
  signedBytes.set(rawBody, prefix.length);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, signedBytes));
  const expected = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (signature.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i += 1)
    difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return difference === 0;
}

async function recordWebhook(
  supabase: any,
  idempotencyKey: string,
  eventType: string,
  applicationId: string | null,
) {
  const { error } = await supabase
    .from("application_gateway_events")
    .update({
      event_type: eventType,
      application_id: applicationId,
    })
    .eq("idempotency_key", idempotencyKey);
  if (error) throw error;
  return true;
}

async function findApplicationByBatch(supabase: any, batchId: string) {
  for (const column of ["fee_request_sms_batch_id", "fee_confirmation_sms_batch_id"]) {
    const { data, error } = await supabase
      .from("applications")
      .select("id,status,payment_status,fee_request_sms_batch_id,fee_confirmation_sms_batch_id")
      .eq(column, batchId)
      .maybeSingle();
    if (error) throw error;
    if (data) return data;
  }
  return null;
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function encryptCredentials(userId: string, password: string) {
  const encodedKey = Deno.env.get("APPLICATION_CREDENTIALS_ENCRYPTION_KEY");
  if (!encodedKey || !/^[a-fA-F0-9]{64}$/.test(encodedKey))
    throw new Error("Credential encryption key is not configured.");
  const keyBytes = new Uint8Array(
    encodedKey.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)),
  );
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, [
    "encrypt",
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const combined = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(JSON.stringify({ userId, password })),
    ),
  );
  const ciphertext = combined.slice(0, -16);
  const tag = combined.slice(-16);
  return `${toBase64Url(iv)}.${toBase64Url(tag)}.${toBase64Url(ciphertext)}`;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = Deno.env.get("TEXTBEE_WEBHOOK_SECRET");
  if (!secret || secret.length < 20)
    return json({ error: "Webhook secret is missing or too short" }, 503);
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > 64 * 1024)
    return json({ error: "Webhook body is too large" }, 413);
  let rawBody: Uint8Array | null;
  try {
    rawBody = await readBodyLimited(request, 64 * 1024);
  } catch {
    return json({ error: "Could not read webhook body" }, 400);
  }
  if (!rawBody) return json({ error: "Webhook body is too large" }, 413);
  const valid = await verifyTextbeeSignature(
    rawBody,
    request.headers.get("x-textbee-signature"),
    secret,
  );
  if (!valid) return json({ error: "Invalid or expired signature" }, 401);

  let event: {
    webhookEvent?: string;
    idempotencyKey?: string;
    smsId?: string;
    smsBatchId?: string;
    deviceId?: string;
    sender?: string;
    message?: string;
    errorName?: string;
    errorMessage?: string;
  };
  try {
    event = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const idempotencyKey = event.idempotencyKey || event.smsId;
  if (!idempotencyKey || !event.webhookEvent)
    return json({ error: "Missing textbee event identifiers" }, 400);
  const configuredDevice = Deno.env.get("TEXTBEE_DEVICE_ID");
  if (configuredDevice && event.deviceId !== configuredDevice)
    return json({ error: "Unexpected Textbee device" }, 403);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Server configuration error" }, 500);
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const retryableError = async (message: string) => {
    await supabase
      .from("application_gateway_events")
      .delete()
      .eq("idempotency_key", idempotencyKey);
    return json({ error: message }, 503);
  };
  let { error: claimEventError } = await supabase
    .from("application_gateway_events")
    .insert({ idempotency_key: idempotencyKey, event_type: "processing" });
  if (claimEventError?.code === "23505") {
    const { data: existingEvent, error: existingError } = await supabase
      .from("application_gateway_events")
      .select("event_type,created_at")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (existingError) return json({ error: "Could not inspect webhook retry state" }, 503);
    const isStaleClaim =
      existingEvent?.event_type === "processing" &&
      Date.now() - new Date(existingEvent.created_at).getTime() > 5 * 60 * 1000;
    if (!isStaleClaim) {
      if (existingEvent?.event_type === "processing")
        return json({ error: "Webhook event is still processing" }, 503);
      return json({ accepted: true, action: "duplicate_ignored" });
    }
    const { error: deleteError } = await supabase
      .from("application_gateway_events")
      .delete()
      .eq("idempotency_key", idempotencyKey)
      .eq("event_type", "processing");
    if (deleteError) return json({ error: "Could not recover stale webhook claim" }, 503);
    const retryClaim = await supabase
      .from("application_gateway_events")
      .insert({ idempotency_key: idempotencyKey, event_type: "processing" });
    claimEventError = retryClaim.error;
  }
  if (claimEventError) return json({ error: "Could not claim webhook event" }, 500);

  if (event.webhookEvent === "MESSAGE_SENT" && event.smsBatchId) {
    let sentApplication;
    try {
      sentApplication = await findApplicationByBatch(supabase, event.smsBatchId);
    } catch {
      return retryableError("Could not locate sent SMS batch");
    }
    if (
      sentApplication?.fee_request_sms_batch_id === event.smsBatchId &&
      sentApplication.payment_status === "fee_request_queued"
    ) {
      await supabase
        .from("applications")
        .update({ payment_status: "first_sms_sent", updated_at: new Date().toISOString() })
        .eq("id", sentApplication.id)
        .eq("payment_status", "fee_request_queued");
    } else if (
      sentApplication?.fee_confirmation_sms_batch_id === event.smsBatchId &&
      sentApplication.payment_status === "confirmation_sms_queued"
    ) {
      await supabase
        .from("applications")
        .update({ payment_status: "awaiting_confirmation", updated_at: new Date().toISOString() })
        .eq("id", sentApplication.id)
        .eq("payment_status", "confirmation_sms_queued");
    }
    await recordWebhook(
      supabase,
      idempotencyKey,
      "textbee_message_sent",
      sentApplication?.id ?? null,
    );
    return json({
      accepted: true,
      action: sentApplication ? "sms_sent_recorded" : "unmatched_sent_sms",
    });
  }

  if (event.webhookEvent === "MESSAGE_FAILED" && event.smsBatchId) {
    let failedApplication;
    try {
      failedApplication = await findApplicationByBatch(supabase, event.smsBatchId);
    } catch {
      return retryableError("Could not locate failed SMS batch");
    }
    if (failedApplication && failedApplication.status !== "confirmed") {
      await supabase
        .from("applications")
        .update({
          status: "needs_operations",
          payment_status: "failed",
          operations_note: `Textbee reports a failed Teletalk SMS (${(event.errorName ?? "unknown error").slice(0, 100)}). ${(event.errorMessage ?? "Check the gateway phone and SIM.").slice(0, 500)}`,
          updated_at: new Date().toISOString(),
        })
        .eq("id", failedApplication.id)
        .neq("status", "confirmed");
      await supabase.from("application_events").insert({
        application_id: failedApplication.id,
        event_type: "teletalk_sms_delivery_failed",
        details: { sms_batch_id: event.smsBatchId, error_name: event.errorName ?? null },
      });
    }
    await recordWebhook(
      supabase,
      idempotencyKey,
      "textbee_message_failed",
      failedApplication?.id ?? null,
    );
    return json({
      accepted: true,
      action: failedApplication ? "needs_operations" : "unmatched_failed_sms",
    });
  }

  if (event.webhookEvent !== "MESSAGE_RECEIVED") {
    await recordWebhook(supabase, idempotencyKey, event.webhookEvent, null);
    return json({ accepted: true, action: "event_ignored" });
  }

  const sender = event.sender ?? "";
  const smsBody = event.message?.trim() ?? "";
  if (sender.replace(/\D/g, "") !== "16222") {
    await recordWebhook(supabase, idempotencyKey, "ignored_non_teletalk_sender", null);
    return json({ accepted: true, action: "ignored_non_teletalk_sender" });
  }
  if (!smsBody) {
    await recordWebhook(supabase, idempotencyKey, "ignored_empty_sms", null);
    return json({ accepted: true, action: "ignored_empty_sms" });
  }

  const { data: candidates, error: queryError } = await supabase
    .from("applications")
    .select("id,user_id,status,payment_status,post_code,external_user_id,gateway_correlation_id")
    .eq("status", "awaiting_payment")
    .in("payment_status", [
      "fee_request_processing",
      "fee_request_queued",
      "first_sms_sent",
      "processing_pin",
      "confirmation_sms_queued",
      "awaiting_confirmation",
    ])
    .limit(2);
  if (queryError) return retryableError("Could not find pending application");
  if (!candidates || candidates.length !== 1) {
    await recordWebhook(
      supabase,
      idempotencyKey,
      "sms_needs_operations_no_unique_transaction",
      null,
    );
    return json({
      accepted: true,
      action: "needs_operations",
      reason: "Expected exactly one active Teletalk SMS transaction",
    });
  }

  const application = candidates[0];
  const now = new Date().toISOString();
  const pin = smsBody.match(/\bPIN\s*[:=-]?\s*(\d{4,10})\b/i)?.[1];
  const isFirstFeeReply = [
    "fee_request_processing",
    "fee_request_queued",
    "first_sms_sent",
  ].includes(application.payment_status);
  if ((isFirstFeeReply || application.payment_status === "processing_pin") && pin) {
    if (!pin || !application.post_code) {
      await supabase
        .from("applications")
        .update({
          status: "needs_operations",
          operations_note: "Teletalk SMS reply could not be safely parsed.",
          updated_at: now,
        })
        .eq("id", application.id);
      await recordWebhook(supabase, idempotencyKey, "sms_reply_needs_operations", application.id);
      return json({ accepted: true, action: "needs_operations" });
    }

    const { data: claimed, error: claimError } = await supabase
      .from("applications")
      .update({ payment_status: "processing_pin", updated_at: now })
      .eq("id", application.id)
      .in("payment_status", ["fee_request_processing", "fee_request_queued", "first_sms_sent"])
      .select("id")
      .maybeSingle();
    if (claimError) return retryableError("Could not claim SMS reply");
    if (!claimed && application.payment_status !== "processing_pin") {
      await recordWebhook(supabase, idempotencyKey, "duplicate_pin_ignored", application.id);
      return json({ accepted: true, action: "duplicate_or_in_progress" });
    }

    const apiKey = Deno.env.get("TEXTBEE_API_KEY");
    if (!apiKey) {
      await supabase
        .from("applications")
        .update({
          status: "needs_operations",
          payment_status: "failed",
          operations_note: "Textbee API key is not configured.",
          updated_at: now,
        })
        .eq("id", application.id);
      await recordWebhook(supabase, idempotencyKey, "payment_sms_send_failed", application.id);
      return json({ accepted: true, action: "needs_operations" });
    }
    const sendUrl =
      Deno.env.get("TEXTBEE_API_URL") ?? "https://api.textbee.dev/api/v1/gateway/send-sms";
    let response: Response;
    try {
      response = await fetch(sendUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "Idempotency-Key": `chakri-payment-${application.gateway_correlation_id}-confirm`,
        },
        body: JSON.stringify({
          recipients: ["16222"],
          message: `${application.post_code} YES ${pin}`,
          ...(Deno.env.get("TEXTBEE_DEVICE_ID")
            ? { deviceId: Deno.env.get("TEXTBEE_DEVICE_ID") }
            : {}),
          ...(Deno.env.get("TEXTBEE_SIM_SLOT_INDEX")
            ? { simSlotIndex: Number(Deno.env.get("TEXTBEE_SIM_SLOT_INDEX")) }
            : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      await supabase
        .from("applications")
        .update({
          status: "awaiting_payment",
          payment_status: "processing_pin",
          operations_note:
            "Textbee timed out while queuing the payment confirmation SMS. Check Textbee delivery status before retrying.",
          updated_at: now,
        })
        .eq("id", application.id);
      await recordWebhook(supabase, idempotencyKey, "payment_sms_send_failed", application.id);
      return json({ accepted: true, action: "needs_operations" });
    }
    if (!response.ok) {
      const uncertain = response.status >= 500;
      await supabase
        .from("applications")
        .update({
          status: uncertain ? "awaiting_payment" : "needs_operations",
          payment_status: uncertain ? "processing_pin" : "failed",
          operations_note: `Textbee could not confirm the payment confirmation SMS request (HTTP ${response.status}). ${uncertain ? "Check Textbee delivery status before retrying." : "Review the device configuration."}`,
          updated_at: now,
        })
        .eq("id", application.id);
      await recordWebhook(supabase, idempotencyKey, "payment_sms_send_failed", application.id);
      return json({ accepted: true, action: "needs_operations" });
    }
    let result: any;
    try {
      result = await response.json();
    } catch {
      await supabase
        .from("applications")
        .update({
          status: "awaiting_payment",
          payment_status: "processing_pin",
          operations_note:
            "Textbee returned an unreadable response after the payment SMS request. Check delivery status before retrying.",
          updated_at: now,
        })
        .eq("id", application.id);
      await recordWebhook(
        supabase,
        idempotencyKey,
        "payment_sms_response_unreadable",
        application.id,
      );
      return json({ accepted: true, action: "needs_operations" });
    }
    const smsBatchId = result?.data?.smsBatchId;
    if (!smsBatchId) {
      await supabase
        .from("applications")
        .update({
          status: "awaiting_payment",
          payment_status: "processing_pin",
          operations_note:
            "Textbee accepted the payment SMS request but returned no batch ID. Check delivery status before retrying.",
          updated_at: now,
        })
        .eq("id", application.id);
      await recordWebhook(supabase, idempotencyKey, "payment_sms_missing_batch_id", application.id);
      return json({ accepted: true, action: "needs_operations" });
    }
    const { error: updateError } = await supabase
      .from("applications")
      .update({
        payment_status: "confirmation_sms_queued",
        fee_confirmation_sms_batch_id: smsBatchId,
        updated_at: now,
      })
      .eq("id", application.id);
    if (updateError) return retryableError("SMS was queued but state could not be updated");
    await supabase.from("application_events").insert({
      application_id: application.id,
      event_type: "payment_confirmation_sms_sent",
      details: { textbee_sms_id: event.smsId ?? null },
    });
    await recordWebhook(supabase, idempotencyKey, "payment_confirmation_sms_sent", application.id);
    return json({ accepted: true, action: "confirmation_sms_sent" });
  }

  const externalUserId = application.external_user_id ?? "";
  const escapedUserId = externalUserId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hasMatchingUserId =
    !!externalUserId &&
    new RegExp(`(^|[^A-Za-z0-9])${escapedUserId}($|[^A-Za-z0-9])`, "i").test(smsBody);
  const confirmsPayment =
    /\b(?:payment|fee)\b.{0,60}\b(?:paid|received|successful|completed|confirmed)\b/i.test(smsBody);
  const hasCredentialConfirmation = /\bpassword\b/i.test(smsBody);
  if (!hasMatchingUserId || (!confirmsPayment && !hasCredentialConfirmation)) {
    await supabase.from("application_events").insert({
      application_id: application.id,
      event_type: "unmatched_final_sms",
      details: { textbee_sms_id: event.smsId ?? null },
    });
    await recordWebhook(supabase, idempotencyKey, "unmatched_final_sms", application.id);
    return json({ accepted: true, action: "needs_operations" });
  }

  const password = smsBody.match(/\bpassword\s*[:=-]?\s*([A-Za-z0-9]{4,100})\b/i)?.[1];
  let credentialsCiphertext: string | undefined;
  if (password && application.external_user_id) {
    try {
      credentialsCiphertext = await encryptCredentials(application.external_user_id, password);
    } catch {
      await supabase
        .from("applications")
        .update({
          status: "needs_operations",
          payment_status: "paid",
          operations_note:
            "Teletalk confirmed payment, but credential encryption is unavailable. Store the password securely in operations.",
          updated_at: now,
        })
        .eq("id", application.id);
      await supabase.from("application_events").insert({
        application_id: application.id,
        event_type: "credential_encryption_failed",
        details: { textbee_sms_id: event.smsId ?? null },
      });
      await recordWebhook(supabase, idempotencyKey, "credential_encryption_failed", application.id);
      return json({ accepted: true, action: "needs_operations" });
    }
  }
  const { data: confirmed, error: confirmError } = await supabase
    .from("applications")
    .update({
      status: "confirmed",
      payment_status: "paid",
      operations_note: "Teletalk payment confirmation received.",
      ...(credentialsCiphertext ? { credentials_ciphertext: credentialsCiphertext } : {}),
      updated_at: now,
    })
    .eq("id", application.id)
    .in("payment_status", ["processing_pin", "confirmation_sms_queued", "awaiting_confirmation"])
    .select("id")
    .maybeSingle();
  if (confirmError) return retryableError("Could not save confirmation");
  if (!confirmed) {
    await recordWebhook(supabase, idempotencyKey, "duplicate_confirmation_ignored", application.id);
    return json({ accepted: true, action: "duplicate_or_already_confirmed" });
  }
  await supabase.from("application_events").insert({
    application_id: application.id,
    event_type: "teletalk_payment_confirmed",
    details: { textbee_sms_id: event.smsId ?? null },
  });
  await recordWebhook(supabase, idempotencyKey, "teletalk_payment_confirmed", application.id);
  return json({ accepted: true, action: "confirmed" });
});
