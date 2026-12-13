import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  ArrowRight,
  BookmarkCheck,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/dictionaries/en";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ChakriFit | Find Bangladesh jobs you qualify for" },
      {
        name: "description",
        content:
          "Upload your CV. ChakriFit matches your profile to selected Bangladesh job circulars and explains your eligibility.",
      },
    ],
  }),
  component: Landing,
});

const faqKeys: Array<{ q: TranslationKey; a: TranslationKey }> = [
  { q: "faq.q1", a: "faq.a1" },
  { q: "faq.q2", a: "faq.a2" },
  { q: "faq.q3", a: "faq.a3" },
  { q: "faq.q4", a: "faq.a4" },
  { q: "faq.q5", a: "faq.a5" },
  { q: "faq.q6", a: "faq.a6" },
];

function Landing() {
  const t = useT();
  return (
    <div className="min-h-screen">
      <SiteHeader
        theme="dark"
        right={
          <>
            <Link to="/jobs">
              <Button
                variant="ghost"
                size="sm"
                className="text-white/80 hover:bg-white/10 hover:text-white"
              >
                {t("nav.browseJobs")}
              </Button>
            </Link>
            <Link to="/login">
              <Button
                variant="ghost"
                size="sm"
                className="text-white/80 hover:bg-white/10 hover:text-white"
              >
                {t("nav.logIn")}
              </Button>
            </Link>
            <Link to="/login">
              <Button size="sm">{t("nav.getStarted")}</Button>
            </Link>
          </>
        }
      />

      <main>
        <section className="relative isolate overflow-hidden bg-[#10120f] text-white">
          <div aria-hidden="true" className="radar-grid pointer-events-none absolute inset-0" />
          <div className="relative mx-auto grid max-w-7xl items-center gap-6 px-4 py-10 sm:px-6 sm:py-14 md:min-h-[min(760px,calc(100svh-4rem))] md:grid-cols-[0.86fr_1.14fr] md:gap-4 lg:gap-10 lg:py-16">
            <div className="relative z-10 max-w-3xl py-4 md:py-10">
              <Badge
                variant="outline"
                className="gap-2 border-primary/45 bg-primary/10 px-3 py-1 text-primary"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {t("landing.heroBadge")}
              </Badge>
              <h1 className="mt-6 max-w-2xl text-balance font-display text-4xl font-bold leading-[1.02] tracking-[-0.055em] text-white sm:text-5xl lg:text-[4.35rem]">
                {t("landing.heroTitle")}
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-white/65 sm:text-lg sm:leading-8">
                {t("landing.heroSubtitle")}
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link to="/login">
                  <Button size="lg" className="w-full sm:w-auto">
                    <Upload className="h-4 w-4" />
                    {t("landing.uploadResume")}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/jobs">
                  <Button
                    size="lg"
                    variant="outline"
                    className="w-full border-white/20 bg-white/[0.04] text-white hover:bg-white/10 hover:text-white sm:w-auto"
                  >
                    {t("nav.browseJobs")}
                  </Button>
                </Link>
              </div>
              <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-white/60">
                <TrustItem icon={ShieldCheck} label={t("landing.trustIndependent")} />
                <TrustItem icon={LockKeyhole} label={t("landing.trustPrivate")} />
              </div>
            </div>

            <ProductPreview t={t} />
          </div>
        </section>

        <section id="workflow" className="border-y border-border/70 bg-card">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[0.7fr_1.3fr] lg:py-20">
            <div>
              <h2 className="max-w-md text-3xl font-bold leading-tight">
                {t("landing.workflowTitle")}
              </h2>
              <p className="mt-4 max-w-md text-sm leading-6 text-muted-foreground">
                {t("landing.whyBody")}
              </p>
            </div>
            <div className="grid gap-6 border-t border-border/70 pt-6 md:grid-cols-3 md:border-l md:border-t-0 md:pl-8 md:pt-0">
              <Step
                icon={Upload}
                title={t("landing.stepUpload")}
                body={t("landing.stepUploadBody")}
              />
              <Step
                icon={FileSearch}
                title={t("landing.stepParse")}
                body={t("landing.stepParseBody")}
              />
              <Step
                icon={BookmarkCheck}
                title={t("landing.stepAct")}
                body={t("landing.stepActBody")}
              />
            </div>
          </div>
        </section>

        <section className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:py-20">
          <div>
            <h2 className="text-3xl font-bold">{t("landing.whyTitle")}</h2>
            <p className="mt-4 max-w-xl leading-7 text-muted-foreground">{t("landing.whyBody")}</p>
          </div>
          <div className="grid gap-x-8 sm:grid-cols-2">
            <Feature
              icon={CheckCircle2}
              title={t("landing.featRequirement")}
              body={t("landing.featRequirementBody")}
            />
            <Feature
              icon={Sparkles}
              title={t("landing.featPlain")}
              body={t("landing.featPlainBody")}
            />
            <Feature
              icon={ExternalLink}
              title={t("landing.featOfficial")}
              body={t("landing.featOfficialBody")}
            />
            <Feature
              icon={LockKeyhole}
              title={t("landing.featPrivate")}
              body={t("landing.featPrivateBody")}
            />
          </div>
        </section>

        <section
          id="faq"
          className="mx-auto grid max-w-7xl gap-8 px-4 py-16 sm:px-6 lg:grid-cols-[0.8fr_1.2fr]"
        >
          <div>
            <h2 className="text-3xl font-bold">{t("landing.faqTitle")}</h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
              {t("landing.footerDisclaimer")}
            </p>
          </div>
          <Accordion type="single" collapsible className="border-t border-border/70">
            {faqKeys.map((f, i) => (
              <AccordionItem key={f.q} value={`q${i}`}>
                <AccordionTrigger className="text-left">{t(f.q)}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{t(f.a)}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>

        <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
          <div className="rounded-2xl bg-primary p-7 text-primary-foreground sm:p-10">
            <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-3xl font-bold">{t("landing.ctaTitle")}</h2>
                <p className="mt-2 max-w-2xl text-primary-foreground/82">{t("landing.ctaBody")}</p>
              </div>
              <Link to="/login">
                <Button size="lg" variant="secondary" className="w-full md:w-auto">
                  {t("landing.ctaButton")}
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

function ProductPreview({ t }: { t: ReturnType<typeof useT> }) {
  return (
    <div className="relative mx-auto w-full max-w-[640px] py-3 md:py-0">
      <div className="relative aspect-square overflow-hidden rounded-[50%] border border-white/10 bg-[#111510] shadow-[0_0_90px_rgba(190,255,72,0.08)]">
        <img
          src="/eligibility-radar.png"
          alt=""
          aria-hidden="true"
          className="radar-art absolute inset-0 h-full w-full object-contain"
          fetchPriority="high"
        />
        <div className="radar-orbit pointer-events-none absolute inset-[8%] m-auto aspect-square w-[84%] rounded-full border border-dashed border-white/15">
          <span className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-primary shadow-[0_0_20px_rgba(190,255,72,0.85)]" />
        </div>
        <div className="absolute left-[8%] top-[22%] rounded-md border border-white/10 bg-[#10120f]/85 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.18em] text-white/80 backdrop-blur">
          <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-[#ff8878]" />
          {t("job.ageRequirement")}
        </div>
        <div className="absolute right-[4%] top-[38%] rounded-md border border-white/10 bg-[#10120f]/85 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.18em] text-white/80 backdrop-blur">
          <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-cyan-300" />
          {t("job.educationRequirements")}
        </div>
        <div className="absolute bottom-[20%] left-[13%] rounded-md border border-white/10 bg-[#10120f]/85 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.18em] text-white/80 backdrop-blur">
          <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-primary" />
          {t("common.deadline")}
        </div>
      </div>
      <div className="absolute bottom-0 right-1 rounded bg-[#10120f] px-2 py-1 font-mono text-[9px] uppercase tracking-[0.2em] text-white/40 md:bottom-3">
        {t("landing.radarCaption")}
      </div>
    </div>
  );
}

function TrustItem({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon className="h-4 w-4 shrink-0 text-primary" />
      <span>{label}</span>
    </div>
  );
}

function Step({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <article className="border-t border-border/70 pt-5 md:border-0 md:pt-0">
      <div className="flex items-center gap-2 text-xs font-bold tabular-nums text-primary">
        <Icon className="h-4 w-4" />
        <span>{title}</span>
      </div>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">{body}</p>
    </article>
  );
}

function Feature({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <article className="border-t border-border/70 py-5 first:border-t-0 sm:first:border-t sm:[&:nth-child(-n+2)]:border-t-0">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="font-semibold">{title}</h3>
      </div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{body}</p>
    </article>
  );
}
