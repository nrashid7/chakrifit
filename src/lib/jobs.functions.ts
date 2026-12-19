import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  cancelCrawlRunInDb,
  crawlGovernmentJobs,
  getJobFromDb,
  getLatestCrawlRun,
  listJobsFromDb,
} from "./jobs.server";

export const listJobs = createServerFn({ method: "GET" }).handler(async () => {
  return listJobsFromDb();
});

export const getJob = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    return getJobFromDb(data.id);
  });

export const amIAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const adminEmail = process.env.ADMIN_EMAIL;
    if (!adminEmail) return { isAdmin: false };
    const email = typeof context.claims.email === "string" ? context.claims.email : "";
    return { isAdmin: email.trim().toLowerCase() === adminEmail.trim().toLowerCase() };
  });

const crawlJobsInputSchema = z.object({
  limit: z.number().min(1).max(30).optional(),
  mode: z.enum(["quick", "full"]).default("quick"),
});

// Admin-only manual crawler.
export const crawlJobs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => crawlJobsInputSchema.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const adminEmail = process.env.ADMIN_EMAIL;
    const email = typeof context.claims.email === "string" ? context.claims.email : "";
    const userId = typeof context.claims.sub === "string" ? context.claims.sub : undefined;
    if (!adminEmail || email.trim().toLowerCase() !== adminEmail.trim().toLowerCase()) {
      throw new Error("Unauthorized");
    }
    return crawlGovernmentJobs({
      mode: data.mode,
      limit: data.mode === "full" ? undefined : (data.limit ?? 8),
      triggeredBy: userId,
    });
  });

export const latestCrawlRun = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const adminEmail = process.env.ADMIN_EMAIL;
    const email = typeof context.claims.email === "string" ? context.claims.email : "";
    if (!adminEmail || email.trim().toLowerCase() !== adminEmail.trim().toLowerCase()) {
      throw new Error("Unauthorized");
    }
    return getLatestCrawlRun();
  });

export const cancelCrawlRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ runId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const adminEmail = process.env.ADMIN_EMAIL;
    const email = typeof context.claims.email === "string" ? context.claims.email : "";
    if (!adminEmail || email.trim().toLowerCase() !== adminEmail.trim().toLowerCase()) {
      throw new Error("Unauthorized");
    }
    return cancelCrawlRunInDb(data.runId);
  });
