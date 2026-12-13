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
        right={
          <>
            <Link to="/jobs">
              <Button variant="ghost" size="sm">
                {t("nav.browseJobs")}
              </Button>
            </Link>
            <Link to="/login">
              <Button variant="ghost" size="sm">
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
        <section className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[0.88fr_1.12fr] lg:gap-14 lg:py-20">
          <div className="max-w-3xl">
            <Badge variant="secondary" className="gap-2 px-3 py-1">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              {t("landing.heroBadge")}
            </Badge>
            <h1 className="mt-6 max-w-2xl text-balance font-display text-4xl font-bold leading-[1.04] tracking-[-0.045em] text-foreground sm:text-5xl lg:text-[4.25rem]">
              {t("landing.heroTitle")}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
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
                <Button size="lg" variant="outline" className="w-full bg-card/80 sm:w-auto">
                  {t("nav.browseJobs")}
                </Button>
              </Link>
            </div>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-muted-foreground">
              <TrustItem icon={ShieldCheck} label={t("landing.trustIndependent")} />
              <TrustItem icon={LockKeyhole} label={t("landing.trustPrivate")} />
            </div>
          </div>

          <ProductPreview t={t} />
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
    <div className="relative">
      <div className="overflow-hidden rounded-2xl bg-secondary">
        <img
          src="/chakrifit-job-search.png"
          alt={t("landing.visualAlt")}
          className="aspect-[1.06/1] w-full object-cover object-center sm:aspect-[1.18/1] lg:aspect-[1.02/1]"
          fetchPriority="high"
        />
      </div>
      <div className="absolute bottom-4 left-4 right-4 rounded-xl border border-white/50 bg-white/95 p-4 shadow-lg shadow-black/10 backdrop-blur sm:bottom-6 sm:left-6 sm:right-auto sm:max-w-sm sm:p-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
            <FileSearch className="h-4 w-4" />
          </span>
          <div>
            <p className="font-semibold text-foreground">{t("landing.visualTitle")}</p>
            <p className="mt-1 text-sm leading-5 text-muted-foreground">
              {t("landing.visualCaption")}
            </p>
          </div>
        </div>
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
