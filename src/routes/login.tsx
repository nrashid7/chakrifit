import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState, useEffect, type FormEvent } from "react";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { BriefcaseBusiness, CheckCircle2, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { LanguageToggle } from "@/components/language-toggle";
import { useT } from "@/i18n";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Log in | ChakriFit" }] }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    if (!configured) return;
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) navigate({ to: "/dashboard", replace: true });
    });
  }, [configured, navigate]);

  async function handleSignup(e: FormEvent) {
    e.preventDefault();
    if (!configured) return toast.error("Supabase is not configured in this environment.");
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.origin + "/dashboard" },
    });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success(t("login.checkEmail"));
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    if (!configured) return toast.error("Supabase is not configured in this environment.");
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) return toast.error(error.message);
    navigate({ to: "/dashboard", replace: true });
  }

  async function handleGoogle() {
    if (!configured) return toast.error("Supabase is not configured in this environment.");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) toast.error(error.message ?? "Google sign-in failed");
  }

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(440px,0.78fr)]">
      <section className="hidden overflow-hidden bg-secondary/55 px-10 py-10 text-foreground lg:flex lg:flex-col lg:justify-between xl:px-16">
        <Link to="/" className="flex items-center gap-3 font-display text-xl font-bold">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <BriefcaseBusiness className="h-5 w-5" />
          </span>
          ChakriFit
        </Link>
        <div className="relative w-full max-w-3xl">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-primary">
            <Sparkles className="h-4 w-4" />
            {t("login.heroBadge")}
          </p>
          <h1 className="mt-4 max-w-2xl text-balance font-display text-4xl font-bold leading-[1.08] tracking-[-0.04em] xl:text-5xl">
            {t("login.heroTitle")}
          </h1>
          <div className="mt-8 grid gap-3 text-sm text-muted-foreground sm:grid-cols-2">
            <span className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" /> {t("login.heroPrivate")}
            </span>
            <span className="flex items-center gap-2">
              <LockKeyhole className="h-4 w-4 text-primary" /> {t("login.heroRls")}
            </span>
          </div>
          <img
            src="/chakrifit-job-search.png"
            alt={t("landing.visualAlt")}
            className="mt-8 aspect-[2.4/1] w-full rounded-xl object-cover object-center"
          />
        </div>
        <p className="text-xs text-muted-foreground">{t("login.heroDisclaimer")}</p>
      </section>

      <main className="relative flex min-h-dvh items-center justify-center bg-card px-4 py-14 sm:px-8 lg:border-l lg:border-border/70">
        <div className="absolute right-4 top-4 sm:right-8 sm:top-6">
          <LanguageToggle />
        </div>
        <div className="w-full max-w-sm">
          <Link
            to="/"
            className="mb-8 flex items-center justify-center gap-2 font-display text-xl font-bold lg:hidden"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <BriefcaseBusiness className="h-5 w-5" />
            </span>
            ChakriFit
          </Link>

          <div>
            {!configured && (
              <div className="mb-6 border-l-2 border-warning bg-warning/10 px-4 py-3 text-sm leading-6">
                {t("login.unavailableMessage")}{" "}
                <Link
                  to="/jobs"
                  className="font-semibold text-primary underline underline-offset-4"
                >
                  {t("nav.browseJobs")}
                </Link>
              </div>
            )}
            <div className="mb-5">
              <div className="mb-3 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.1em] text-primary">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {t("login.heroBadge")}
              </div>
              <h1 className="text-2xl font-bold">{t("login.welcomeBack")}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{t("login.subtitle")}</p>
            </div>

            <Tabs defaultValue="login">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="login">{t("login.logIn")}</TabsTrigger>
                <TabsTrigger value="signup">{t("login.signUp")}</TabsTrigger>
              </TabsList>

              <TabsContent value="login">
                <form onSubmit={handleLogin} className="mt-4 space-y-3">
                  <div>
                    <Label>{t("login.email")}</Label>
                    <Input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <Label>{t("login.password")}</Label>
                    <Input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                  </div>
                  <Button type="submit" className="mt-1 w-full" disabled={loading}>
                    {t("login.logIn")}
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="signup">
                <form onSubmit={handleSignup} className="mt-4 space-y-3">
                  <div>
                    <Label>{t("login.email")}</Label>
                    <Input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <Label>{t("login.password")}</Label>
                    <Input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={6}
                    />
                  </div>
                  <Button type="submit" className="mt-1 w-full" disabled={loading}>
                    {t("login.createAccount")}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>

            <div className="my-5 flex items-center gap-2 text-xs text-muted-foreground">
              <div className="h-px flex-1 bg-border" /> {t("login.or")}{" "}
              <div className="h-px flex-1 bg-border" />
            </div>
            <Button variant="outline" className="w-full bg-background/80" onClick={handleGoogle}>
              {t("login.continueGoogle")}
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
