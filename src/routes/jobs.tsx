import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LayoutDashboard, LogIn } from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { useT } from "@/i18n";

export const Route = createFileRoute("/jobs")({
  component: PublicJobsLayout,
});

function PublicJobsLayout() {
  const t = useT();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured()) {
      setSignedIn(false);
      return () => {
        active = false;
      };
    }
    supabase.auth.getUser().then(({ data }) => {
      if (active) setSignedIn(!!data.user);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(!!session?.user);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader
        right={
          <>
            <Link to="/jobs">
              <Button variant="secondary" size="sm">
                {t("nav.browseJobs")}
              </Button>
            </Link>
            {signedIn ? (
              <Link to="/dashboard">
                <Button variant="ghost" size="sm">
                  <LayoutDashboard className="h-4 w-4" />
                  <span className="hidden sm:inline">{t("nav.dashboard")}</span>
                </Button>
              </Link>
            ) : (
              <Link to="/login">
                <Button size="sm">
                  <LogIn className="h-4 w-4" />
                  {t("nav.logIn")}
                </Button>
              </Link>
            )}
          </>
        }
      />
      <main
        className={`mx-auto w-full flex-1 px-4 py-6 sm:px-6 lg:py-8 ${
          pathname.startsWith("/jobs/") ? "max-w-5xl" : "max-w-7xl"
        }`}
      >
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}
