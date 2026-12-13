import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { listJobs } from "@/lib/jobs.functions";
import { listMatches } from "@/lib/matches.functions";
import { listSaved, toggleSave } from "@/lib/saved.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/app-ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  CalendarClock,
  ExternalLink,
  Loader2,
  Search,
} from "lucide-react";
import { eligibilityLabel, useLanguage, useT } from "@/i18n";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/jobs/")({
  head: () => ({
    meta: [
      { title: "Browse jobs | ChakriFit" },
      {
        name: "description",
        content:
          "Browse current Teletalk positions, selected university and bank circulars, and private-sector leads discovered through CircularBD.",
      },
    ],
  }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData({
      queryKey: ["jobs"],
      queryFn: () => listJobs(),
    }),
  component: JobsBrowser,
});

type JobRow = {
  id: string;
  title: string;
  title_bn: string | null;
  organization: string | null;
  organization_name_bn: string | null;
  deadline: string | null;
  salary: string | null;
  circular_url: string | null;
  application_url: string | null;
  parsed_json: unknown;
  created_at?: string | null;
};

type RequirementsStatus = "parsed" | "partial" | "unknown";

type MatchInfo = {
  score: number;
  status:
    | "eligible"
    | "potentially_eligible"
    | "needs_verification"
    | "not_eligible"
    | "insufficient_information";
};

type Filter = "all" | "eligible" | "partial" | "not_eligible" | "saved" | "deadline_soon";
type Sort = "deadline_asc" | "score_desc" | "newest";

function JobsBrowser() {
  const t = useT();
  const { language } = useLanguage();
  const qc = useQueryClient();
  const initialJobs = Route.useLoaderData();
  const listJobsFn = useServerFn(listJobs);
  const listMatchesFn = useServerFn(listMatches);
  const listSavedFn = useServerFn(listSaved);
  const toggleFn = useServerFn(toggleSave);

  const auth = useQuery({
    queryKey: ["auth-user"],
    queryFn: async () => {
      if (!isSupabaseConfigured()) return null;
      const { data } = await supabase.auth.getUser();
      return data.user;
    },
    enabled: isSupabaseConfigured(),
    staleTime: 60_000,
  });
  const signedIn = !!auth.data;
  const jobs = useQuery({
    queryKey: ["jobs"],
    queryFn: () => listJobsFn(),
    initialData: initialJobs,
    staleTime: 60_000,
  });
  const matches = useQuery({
    queryKey: ["matches"],
    queryFn: () => listMatchesFn(),
    enabled: signedIn,
  });
  const saved = useQuery({
    queryKey: ["saved"],
    queryFn: () => listSavedFn(),
    enabled: signedIn,
  });

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("deadline_asc");
  const [visibleCount, setVisibleCount] = useState(30);

  const matchByJob = useMemo(() => {
    const map = new Map<string, MatchInfo>();
    for (const m of matches.data?.matches ?? []) {
      const row = m as { job_id: string; score: number; eligibility_status: MatchInfo["status"] };
      map.set(row.job_id, { score: row.score, status: row.eligibility_status });
    }
    return map;
  }, [matches.data]);

  const savedSet = useMemo(() => {
    const s = new Set<string>();
    for (const row of saved.data?.saved ?? []) {
      const r = row as { job_id: string };
      s.add(r.job_id);
    }
    return s;
  }, [saved.data]);

  const allJobs = useMemo(() => (jobs.data?.jobs ?? []) as JobRow[], [jobs.data]);
  const sourceStatus = jobs.data?.sourceStatus;

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const soonThreshold = Date.now() + 7 * 24 * 60 * 60 * 1000;
    let rows = allJobs.filter((j) => {
      if (q) {
        const hay = `${j.title} ${j.organization ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const m = matchByJob.get(j.id);
      if (filter === "eligible" && m?.status !== "eligible") return false;
      if (
        filter === "partial" &&
        m?.status !== "potentially_eligible" &&
        m?.status !== "needs_verification" &&
        m?.status !== "insufficient_information"
      ) {
        return false;
      }
      if (filter === "not_eligible" && m?.status !== "not_eligible") return false;
      if (filter === "saved" && !savedSet.has(j.id)) return false;
      if (filter === "deadline_soon") {
        if (!j.deadline) return false;
        const t = new Date(j.deadline).getTime();
        if (isNaN(t)) return false;
        if (t < Date.now() || t > soonThreshold) return false;
      }
      return true;
    });
    rows = rows.slice();
    if (sort === "deadline_asc") {
      rows.sort((a, b) => {
        const ad = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY;
        const bd = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY;
        return ad - bd;
      });
    } else if (sort === "score_desc") {
      rows.sort(
        (a, b) => (matchByJob.get(b.id)?.score ?? -1) - (matchByJob.get(a.id)?.score ?? -1),
      );
    } else {
      rows.sort((a, b) => {
        const at = a.created_at ? new Date(a.created_at).getTime() : 0;
        const bt = b.created_at ? new Date(b.created_at).getTime() : 0;
        return bt - at;
      });
    }
    return rows;
  }, [allJobs, search, filter, sort, matchByJob, savedSet]);

  async function handleToggle(jobId: string) {
    try {
      const r = await toggleFn({ data: { jobId } });
      toast.success(r.saved ? t("common.saved") : t("common.removed"));
      qc.invalidateQueries({ queryKey: ["saved"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t("jobs.title")} description={t("jobs.subtitle")} icon={Search} />

      {sourceStatus === "live_preview" && (
        <div className="flex items-start gap-3 border-y border-border/70 py-3 text-sm leading-6 text-muted-foreground">
          <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" />
          <p>
            Live Teletalk positions, selected university and bank circulars, and private-sector
            leads discovered through CircularBD are shown in read-only preview mode. The source list
            is still growing; confirm third-party listings with the employer before applying.
            Sign-in, saved jobs, and profile matching become available after Supabase is configured.
          </p>
        </div>
      )}

      <section className="space-y-4 rounded-xl border border-border/70 bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleCount(30);
              }}
              placeholder={t("jobs.searchPlaceholder")}
              className="pl-9"
            />
          </div>
          <Select
            value={sort}
            onValueChange={(v) => {
              setSort(v as Sort);
              setVisibleCount(30);
            }}
          >
            <SelectTrigger className="w-full lg:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="deadline_asc">{t("jobs.sort.deadline")}</SelectItem>
              {signedIn && <SelectItem value="score_desc">{t("jobs.sort.score")}</SelectItem>}
              <SelectItem value="newest">{t("jobs.sort.newest")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Tabs
          value={filter}
          onValueChange={(v) => {
            setFilter(v as Filter);
            setVisibleCount(30);
          }}
        >
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-muted/65 p-1">
            <TabsTrigger value="all">
              {t("jobs.filter.all")} ({allJobs.length})
            </TabsTrigger>
            {signedIn && (
              <>
                <TabsTrigger value="eligible">{t("jobs.filter.eligible")}</TabsTrigger>
                <TabsTrigger value="partial">{t("jobs.filter.partial")}</TabsTrigger>
                <TabsTrigger value="not_eligible">{t("jobs.filter.notEligible")}</TabsTrigger>
                <TabsTrigger value="saved">
                  {t("jobs.filter.saved")} ({savedSet.size})
                </TabsTrigger>
              </>
            )}
            <TabsTrigger value="deadline_soon">{t("jobs.filter.deadlineSoon")}</TabsTrigger>
          </TabsList>
        </Tabs>
      </section>

      {jobs.isLoading ? (
        <div className="py-16 text-center text-muted-foreground">
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-primary" />
          <p className="mt-3 text-sm">{t("jobs.loading")}</p>
        </div>
      ) : visible.length === 0 ? (
        <EmptyState title={t("jobs.noResults")} description={t("jobs.subtitle")} icon={Search} />
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>
              {t("jobs.showingResults", {
                shown: String(Math.min(visibleCount, visible.length)),
                total: String(visible.length),
              })}
            </span>
            {sourceStatus === "live_preview" && (
              <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                {t("jobs.publicListings")}
              </span>
            )}
          </div>
          {visible.slice(0, visibleCount).map((j) => {
            const m = matchByJob.get(j.id);
            const isSaved = savedSet.has(j.id);
            const applicationUrl = safeExternalUrl(j.application_url);
            const deadlinePassed =
              !!j.deadline && new Date(`${j.deadline}T23:59:59+06:00`) < new Date();
            return (
              <article
                key={j.id}
                className="group relative grid gap-5 overflow-hidden rounded-xl border border-border/70 bg-card px-5 py-5 transition duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_14px_40px_rgba(23,32,23,0.08)] sm:grid-cols-[minmax(0,1fr)_auto] sm:px-6"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-1 bg-primary opacity-0 transition-opacity group-hover:opacity-100"
                />
                <div className="min-w-0 pl-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <RequirementsBadge status={getRequirementsStatus(j.parsed_json)} t={t} />
                    {m && (
                      <Badge variant={m.status === "eligible" ? "default" : "outline"}>
                        {eligibilityLabel(m.status, t)}
                      </Badge>
                    )}
                  </div>
                  <Link
                    to="/jobs/$jobId"
                    params={{ jobId: j.id }}
                    className="mt-3 block max-w-3xl text-pretty text-xl font-bold leading-snug tracking-[-0.025em] text-foreground transition-colors hover:text-primary sm:text-2xl"
                  >
                    {language === "bn" && j.title_bn ? j.title_bn : j.title}
                  </Link>
                  <p className="mt-1.5 truncate text-sm font-medium text-muted-foreground">
                    {language === "bn" && j.organization_name_bn
                      ? j.organization_name_bn
                      : (j.organization ?? t("common.bangladeshGov"))}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
                    {j.deadline && (
                      <span
                        className={
                          deadlinePassed
                            ? "flex items-center gap-1.5 text-muted-foreground/75"
                            : "flex items-center gap-1.5 text-foreground/80"
                        }
                      >
                        <CalendarClock className="h-4 w-4 text-primary" />
                        <span className="text-muted-foreground">{t("common.deadline")}</span>
                        <span className="font-semibold tabular-nums">{j.deadline}</span>
                      </span>
                    )}
                    {j.salary && <span className="font-medium text-foreground/75">{j.salary}</span>}
                    {j.circular_url && (
                      <a
                        href={j.circular_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        {t("job.officialCircular")} <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-4 sm:flex-col sm:items-end sm:justify-center sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
                  {m && (
                    <div className="font-mono text-xs font-semibold tabular-nums text-foreground/65">
                      {m.score}% {t("common.yourScore")}
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    {signedIn && (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={isSaved ? t("common.saved") : t("job.saveJob")}
                        onClick={() => handleToggle(j.id)}
                      >
                        {isSaved ? (
                          <BookmarkCheck className="h-4 w-4 text-primary" />
                        ) : (
                          <BookmarkPlus className="h-4 w-4" />
                        )}
                      </Button>
                    )}
                    {!deadlinePassed && applicationUrl && (
                      <a href={applicationUrl} target="_blank" rel="noreferrer">
                        <Button size="sm" className="min-w-[108px] font-semibold">
                          {t("job.applyNow")} <ArrowRight className="h-4 w-4" />
                        </Button>
                      </a>
                    )}
                    <Link to="/jobs/$jobId" params={{ jobId: j.id }}>
                      <Button size="sm" variant="outline" className="min-w-[96px]">
                        {t("common.details")}
                      </Button>
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
          {visible.length > 30 && (
            <div className="flex flex-col items-center gap-3 px-4 py-5 sm:flex-row sm:justify-between sm:px-5">
              <p className="text-sm text-muted-foreground">
                {t("jobs.showingResults", {
                  shown: String(Math.min(visibleCount, visible.length)),
                  total: String(visible.length),
                })}
              </p>
              {visibleCount < visible.length && (
                <Button variant="outline" onClick={() => setVisibleCount((count) => count + 30)}>
                  {t("jobs.showMore")}
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function getRequirementsStatus(value: unknown): RequirementsStatus {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "unknown";
  const status = (value as { requirements_status?: unknown }).requirements_status;
  return status === "parsed" || status === "partial" || status === "unknown" ? status : "unknown";
}

function RequirementsBadge({
  status,
  t,
}: {
  status: RequirementsStatus;
  t: ReturnType<typeof useT>;
}) {
  if (status === "parsed") return <Badge variant="secondary">{t("req.parsed")}</Badge>;
  if (status === "partial") return <Badge variant="outline">{t("req.partial")}</Badge>;
  return <Badge variant="outline">{t("req.verify")}</Badge>;
}

function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}
