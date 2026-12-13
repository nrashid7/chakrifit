-- ChakriFit revival foundation
-- Canonical source fields, deterministic match states, OCR caching, and tighter
-- crawl-run privacy. This migration is additive and does not delete job data.

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS title_bn TEXT,
  ADD COLUMN IF NOT EXISTS organization_id TEXT,
  ADD COLUMN IF NOT EXISTS organization_name_bn TEXT,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'teletalk',
  ADD COLUMN IF NOT EXISTS source_published_date DATE,
  ADD COLUMN IF NOT EXISTS application_url TEXT,
  ADD COLUMN IF NOT EXISTS source_status TEXT,
  ADD COLUMN IF NOT EXISTS source_document_url TEXT,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS data_quality JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS jobs_active_deadline_idx
  ON public.jobs (is_active, deadline);
CREATE INDEX IF NOT EXISTS jobs_organization_id_idx
  ON public.jobs (organization_id);
CREATE INDEX IF NOT EXISTS jobs_source_idx
  ON public.jobs (source);

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS requirements JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.matches
  DROP CONSTRAINT IF EXISTS matches_eligibility_status_check;

UPDATE public.matches
SET eligibility_status = 'potentially_eligible'
WHERE eligibility_status = 'partial';

ALTER TABLE public.matches
  ADD CONSTRAINT matches_eligibility_status_check
  CHECK (
    eligibility_status IN (
      'eligible',
      'potentially_eligible',
      'needs_verification',
      'not_eligible',
      'insufficient_information'
    )
  );

CREATE TABLE IF NOT EXISTS public.source_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL DEFAULT 'teletalk',
  source_url TEXT,
  document_url TEXT NOT NULL,
  content_hash TEXT,
  extracted_text TEXT,
  extraction_method TEXT NOT NULL DEFAULT 'mistral_ocr',
  extraction_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (extraction_status IN ('pending', 'extracted', 'failed')),
  page_count INTEGER,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source, document_url)
);

ALTER TABLE public.source_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.source_documents FROM anon, authenticated;
GRANT ALL ON public.source_documents TO service_role;

DROP TRIGGER IF EXISTS trg_source_documents_updated ON public.source_documents;
CREATE TRIGGER trg_source_documents_updated
  BEFORE UPDATE ON public.source_documents
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Crawl diagnostics are operational data. Admin UI reads them through a
-- server function using the service role, not directly from the browser.
REVOKE SELECT ON public.crawl_runs FROM authenticated;
GRANT ALL ON public.crawl_runs TO service_role;
