-- Free-launch hardening: bound resume parsing cost, restrict uploads, and
-- remove direct client access to admin-only operational tables.

CREATE TABLE IF NOT EXISTS public.resume_parse_requests (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS resume_parse_requests_user_time_idx
  ON public.resume_parse_requests (user_id, requested_at DESC);

ALTER TABLE public.resume_parse_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.resume_parse_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.resume_parse_requests TO service_role;

CREATE OR REPLACE FUNCTION public.claim_resume_parse_request(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recent_count INTEGER;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT COUNT(*)
    INTO recent_count
    FROM public.resume_parse_requests
   WHERE user_id = p_user_id
     AND requested_at > now() - interval '1 hour';

  IF recent_count >= 10 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.resume_parse_requests (user_id) VALUES (p_user_id);
  DELETE FROM public.resume_parse_requests
   WHERE requested_at < now() - interval '7 days';
  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_resume_parse_request(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_resume_parse_request(UUID) TO service_role;

UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain'
    ]
WHERE id = 'resumes';

DROP POLICY IF EXISTS "Authenticated can read crawl runs" ON public.crawl_runs;
REVOKE SELECT ON public.crawl_runs FROM anon, authenticated;

REVOKE SELECT ON public.application_entitlements, public.applications, public.application_events
  FROM anon, authenticated;
