import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-gateway-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const expectedSecret = Deno.env.get("TELETALK_GATEWAY_WEBHOOK_SECRET");
  if (!expectedSecret || request.headers.get("x-gateway-secret") !== expectedSecret) {
    return json({ error: "Unauthorized" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Server configuration error" }, 500);
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  let event: { from?: string; body?: string; message_id?: string };
  try {
    event = await request.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const smsBody = event.body?.trim() ?? "";
  if (!smsBody || !event.from) return json({ error: "Expected sender and SMS body" }, 400);
  if (!event.from.replace(/\D/g, "").endsWith("16222")) return json({ accepted: true, action: "ignored_non_teletalk_sender" });

  const { data: candidates, error: queryError } = await supabase
    .from("applications")
    .select("id,user_id,status,payment_status,post_code,external_user_id,gateway_correlation_id")
    .eq("status", "awaiting_payment")
    .in("payment_status", ["first_sms_sent", "awaiting_confirmation"])
    .limit(2);
  if (queryError) return json({ error: "Could not find pending application" }, 500);
  if (!candidates || candidates.length !== 1) {
    return json({ accepted: true, action: "needs_operations", reason: "Expected exactly one active Teletalk SMS transaction" });
  }

  const application = candidates[0];
  const gatewayUrl = Deno.env.get("TELETALK_GATEWAY_URL");
  const gatewayToken = Deno.env.get("TELETALK_GATEWAY_TOKEN");
  const simNumber = Deno.env.get("TELETALK_SIM_NUMBER");
  const now = new Date().toISOString();

  if (application.payment_status === "first_sms_sent") {
    const pin = smsBody.match(/\bPIN\s*[:=-]?\s*(\d{4,10})\b/i)?.[1];
    if (!pin || !application.post_code || !gatewayUrl || !gatewayToken || !simNumber) {
      await supabase.from("applications").update({ status: "needs_operations", operations_note: "Teletalk SMS reply could not be safely parsed or gateway credentials are missing.", updated_at: now }).eq("id", application.id);
      await supabase.from("application_events").insert({ application_id: application.id, event_type: "sms_reply_needs_operations", details: { message_id: event.message_id ?? null, reason: "pin_parse_or_configuration" } });
      return json({ accepted: true, action: "needs_operations" });
    }
    const { data: claimed, error: claimError } = await supabase.from("applications")
      .update({ payment_status: "processing_pin", updated_at: now })
      .eq("id", application.id)
      .eq("payment_status", "first_sms_sent")
      .select("id")
      .maybeSingle();
    if (claimError || !claimed) return json({ accepted: true, action: "duplicate_or_in_progress" });
    const response = await fetch(gatewayUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${gatewayToken}` },
      body: JSON.stringify({ to: "16222", from: simNumber, message: `${application.post_code} YES ${pin}`, correlation_id: application.gateway_correlation_id, application_id: application.id }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      await supabase.from("applications").update({ status: "needs_operations", payment_status: "failed", operations_note: "Teletalk PIN received, but the second payment SMS could not be sent.", updated_at: now }).eq("id", application.id);
      await supabase.from("application_events").insert({ application_id: application.id, event_type: "payment_sms_send_failed", details: { status: response.status } });
      return json({ accepted: true, action: "needs_operations" });
    }
    await supabase.from("applications").update({ payment_status: "awaiting_confirmation", updated_at: now }).eq("id", application.id);
    await supabase.from("application_events").insert({ application_id: application.id, event_type: "payment_confirmation_sms_sent", details: { message_id: event.message_id ?? null } });
    return json({ accepted: true, action: "confirmation_sms_sent" });
  }

  const hasMatchingUserId = application.external_user_id && smsBody.includes(application.external_user_id);
  const confirmsPayment = /\b(?:payment|fee)\b.{0,60}\b(?:paid|received|successful|completed|confirmed)\b/i.test(smsBody);
  const hasCredentialConfirmation = /\bpassword\b/i.test(smsBody);
  if (!hasMatchingUserId || (!confirmsPayment && !hasCredentialConfirmation)) {
    await supabase.from("application_events").insert({ application_id: application.id, event_type: "unmatched_final_sms", details: { message_id: event.message_id ?? null } });
    return json({ accepted: true, action: "needs_operations" });
  }

  await supabase.from("applications").update({ status: "confirmed", payment_status: "paid", operations_note: "Teletalk payment confirmation received.", updated_at: now }).eq("id", application.id);
  await supabase.from("application_events").insert({ application_id: application.id, event_type: "teletalk_payment_confirmed", details: { message_id: event.message_id ?? null } });
  return json({ accepted: true, action: "confirmed" });
});
