-- Cache auth.uid() once per statement in RLS policies (Supabase auth RLS
-- initialization-plan guidance) and cover foreign keys used by cascades.
ALTER POLICY "Users manage own profile" ON public.profiles
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users manage own education" ON public.education
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = profile_id AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = profile_id AND p.user_id = (SELECT auth.uid())
    )
  );

ALTER POLICY "Users manage own experience" ON public.experience
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = profile_id AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = profile_id AND p.user_id = (SELECT auth.uid())
    )
  );

ALTER POLICY "Users manage own saved jobs" ON public.saved_jobs
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can view own matches" ON public.matches
  USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can view own application entitlement" ON public.application_entitlements
  USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can view own applications" ON public.applications
  USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can view own application events" ON public.application_events
  USING (
    EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_id AND a.user_id = (SELECT auth.uid())
    )
  );

CREATE INDEX IF NOT EXISTS education_profile_id_idx
  ON public.education (profile_id);
CREATE INDEX IF NOT EXISTS experience_profile_id_idx
  ON public.experience (profile_id);
CREATE INDEX IF NOT EXISTS matches_job_id_idx
  ON public.matches (job_id);
CREATE INDEX IF NOT EXISTS saved_jobs_job_id_idx
  ON public.saved_jobs (job_id);
CREATE INDEX IF NOT EXISTS applications_job_id_idx
  ON public.applications (job_id);
CREATE INDEX IF NOT EXISTS application_gateway_events_application_id_idx
  ON public.application_gateway_events (application_id);
