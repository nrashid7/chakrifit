CREATE TABLE public.job_parse_requests (
  job_id UUID PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.job_parse_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_parse_requests FROM anon, authenticated;
GRANT ALL ON public.job_parse_requests TO service_role;

CREATE OR REPLACE FUNCTION public.claim_job_parse_request(
  p_job_id UUID,
  p_user_id UUID
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claimed BOOLEAN;
BEGIN
  INSERT INTO public.job_parse_requests (job_id, requested_by, requested_at)
  VALUES (p_job_id, p_user_id, now())
  ON CONFLICT (job_id) DO UPDATE
    SET requested_by = EXCLUDED.requested_by,
        requested_at = EXCLUDED.requested_at
    WHERE public.job_parse_requests.requested_at < now() - interval '1 hour'
  RETURNING TRUE INTO claimed;

  RETURN COALESCE(claimed, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_job_parse_request(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_job_parse_request(UUID, UUID) TO service_role;
