CREATE TABLE public.application_entitlements (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('active', 'inactive', 'cancelled')),
  valid_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'needs_operations', 'submitting', 'submitted',
    'awaiting_payment', 'confirmed', 'failed', 'cancelled'
  )),
  payment_status TEXT NOT NULL DEFAULT 'not_started' CHECK (payment_status IN (
    'not_started', 'fee_request_processing', 'fee_request_queued', 'first_sms_sent', 'processing_pin',
    'confirmation_sms_queued', 'awaiting_confirmation', 'paid', 'failed'
  )),
  profile_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  post_code TEXT,
  fee_amount_paisa INTEGER CHECK (fee_amount_paisa IS NULL OR fee_amount_paisa >= 0),
  external_user_id TEXT,
  credentials_ciphertext TEXT,
  applicant_copy_path TEXT,
  operations_note TEXT,
  gateway_correlation_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  fee_request_sms_batch_id TEXT,
  fee_confirmation_sms_batch_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, job_id)
);

CREATE INDEX applications_status_created_idx ON public.applications(status, created_at);
CREATE INDEX applications_user_created_idx ON public.applications(user_id, created_at DESC);
CREATE UNIQUE INDEX applications_single_active_teletalk_payment
  ON public.applications ((true))
  WHERE payment_status IN (
    'fee_request_processing', 'fee_request_queued', 'first_sms_sent', 'processing_pin',
    'confirmation_sms_queued', 'awaiting_confirmation'
  );

CREATE TABLE public.application_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX application_events_application_idx ON public.application_events(application_id, created_at);

CREATE TABLE public.application_gateway_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  application_id UUID REFERENCES public.applications(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.application_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_gateway_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own application entitlement" ON public.application_entitlements
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can view own applications" ON public.applications
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can view own application events" ON public.application_events
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.applications a WHERE a.id = application_id AND a.user_id = auth.uid())
  );

REVOKE ALL ON public.application_entitlements FROM anon, authenticated;
GRANT SELECT ON public.application_entitlements TO authenticated;
REVOKE ALL ON public.applications FROM anon, authenticated;
GRANT SELECT ON public.applications TO authenticated;
REVOKE ALL ON public.application_events FROM anon, authenticated;
GRANT SELECT ON public.application_events TO authenticated;
REVOKE ALL ON public.application_gateway_events FROM anon, authenticated;
GRANT ALL ON public.application_entitlements, public.applications, public.application_events, public.application_gateway_events TO service_role;

INSERT INTO storage.buckets (id, name, public)
VALUES ('applicant-copies', 'applicant-copies', false)
ON CONFLICT (id) DO NOTHING;

UPDATE storage.buckets
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['application/pdf']
WHERE id = 'applicant-copies';
