import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ExternalLink, FileDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader, Surface } from "@/components/app-ui";
import {
  getApplicantCopyUrl,
  listMyApplications,
  type MyApplication,
} from "@/lib/applications.functions";
import { managedApplicationsEnabled } from "@/lib/features";

export const Route = createFileRoute("/_authenticated/applications")({
  beforeLoad: () => {
    if (!managedApplicationsEnabled) throw redirect({ to: "/dashboard", replace: true });
  },
  head: () => ({ meta: [{ title: "My applications | ChakriFit" }] }),
  component: ApplicationsPage,
});

const statusLabels: Record<string, string> = {
  queued: "Queued for ChakriFit",
  needs_operations: "Being reviewed by ChakriFit",
  submitting: "Submitting application",
  submitted: "Form submitted; fee payment pending",
  awaiting_payment: "Fee payment in progress",
  confirmed: "Application and fee confirmed",
  failed: "Needs attention from ChakriFit",
  cancelled: "Cancelled",
};

function ApplicationsPage() {
  const listFn = useServerFn(listMyApplications);
  const copyFn = useServerFn(getApplicantCopyUrl);
  const applications = useQuery({ queryKey: ["applications"], queryFn: () => listFn() });
  const copy = useMutation({
    mutationFn: (applicationId: string) => copyFn({ data: { applicationId } }),
    onSuccess: ({ url }) => window.open(url, "_blank", "noopener,noreferrer"),
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="My applications"
        description="Track submissions and Teletalk fee confirmations handled by ChakriFit."
      />
      {applications.isLoading ? (
        <p className="py-12 text-center text-muted-foreground">Loading applications…</p>
      ) : applications.error ? (
        <Surface>
          <p className="text-sm text-destructive">{applications.error.message}</p>
        </Surface>
      ) : applications.data?.applications.length ? (
        <div className="space-y-3">
          {applications.data.applications.map((item: MyApplication) => (
            <Surface key={item.id}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <h2 className="font-semibold">{item.jobs?.title ?? "Government job"}</h2>
                  <p className="text-sm text-muted-foreground">
                    {item.jobs?.organization ?? "Teletalk"}
                  </p>
                  <p className="pt-2 text-sm font-medium">
                    {statusLabels[item.status] ?? item.status}
                  </p>
                  {item.external_user_id && (
                    <p className="text-sm">
                      Teletalk User ID: <span className="font-mono">{item.external_user_id}</span>
                    </p>
                  )}
                  {item.credentials?.password && (
                    <p className="text-sm">
                      Password: <span className="font-mono">{item.credentials.password}</span>
                    </p>
                  )}
                  {item.fee_amount_paisa != null && (
                    <p className="text-sm text-muted-foreground">
                      Official fee: ৳{(item.fee_amount_paisa / 100).toFixed(2)} ·{" "}
                      {item.payment_status === "paid"
                        ? "Paid"
                        : item.payment_status.replaceAll("_", " ")}
                    </p>
                  )}
                  {item.operations_note && (
                    <p className="max-w-2xl pt-1 text-sm text-muted-foreground">
                      {item.operations_note}
                    </p>
                  )}
                  {!!item.application_events?.length && (
                    <ol
                      aria-label="Application updates"
                      className="mt-3 space-y-1 border-l pl-3 text-xs text-muted-foreground"
                    >
                      {[...item.application_events]
                        .sort((a, b) => a.created_at.localeCompare(b.created_at))
                        .map((event, index) => (
                          <li key={`${event.created_at}-${index}`}>
                            {event.event_type.replaceAll("_", " ")} ·{" "}
                            {new Date(event.created_at).toLocaleString()}
                          </li>
                        ))}
                    </ol>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {item.applicant_copy_path && (
                    <Button
                      variant="outline"
                      disabled={copy.isPending}
                      onClick={() => copy.mutate(item.id)}
                    >
                      {copy.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <FileDown className="h-4 w-4" />
                      )}
                      Applicant copy
                    </Button>
                  )}
                  {item.jobs?.circular_url && (
                    <a href={item.jobs.circular_url} target="_blank" rel="noreferrer">
                      <Button variant="ghost" size="icon" aria-label="Open official circular">
                        <ExternalLink className="h-4 w-4" />
                      </Button>
                    </a>
                  )}
                </div>
              </div>
            </Surface>
          ))}
        </div>
      ) : (
        <Surface>
          <p className="font-medium">No applications yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose a matched job to send an application request to ChakriFit.
          </p>
          <Link to="/jobs" className="mt-4 inline-block">
            <Button>Browse jobs</Button>
          </Link>
        </Surface>
      )}
    </div>
  );
}
