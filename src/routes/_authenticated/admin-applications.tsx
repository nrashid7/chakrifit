import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Surface } from "@/components/app-ui";
import {
  createApplicantCopyUpload,
  grantApplicationEntitlement,
  listOperationsApplications,
  type OperationsApplication,
  updateApplicationOperations,
  type OperationsUpdateInput,
} from "@/lib/applications.functions";
import { supabase } from "@/integrations/supabase/client";
import { managedApplicationsEnabled } from "@/lib/features";

type WorkflowStatus = NonNullable<OperationsUpdateInput["status"]>;
type PaymentStatus = NonNullable<OperationsUpdateInput["paymentStatus"]>;

export const Route = createFileRoute("/_authenticated/admin-applications")({
  beforeLoad: () => {
    if (!managedApplicationsEnabled) throw redirect({ to: "/dashboard", replace: true });
  },
  head: () => ({ meta: [{ title: "Application operations | ChakriFit" }] }),
  component: OperationsPage,
});

function OperationsPage() {
  const qc = useQueryClient();
  const listFn = useServerFn(listOperationsApplications);
  const updateFn = useServerFn(updateApplicationOperations);
  const grantFn = useServerFn(grantApplicationEntitlement);
  const items = useQuery({ queryKey: ["operations-applications"], queryFn: () => listFn() });
  const [entitlementUser, setEntitlementUser] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const grant = useMutation({
    mutationFn: () =>
      grantFn({
        data: {
          userId: entitlementUser,
          validUntil: validUntil ? new Date(validUntil).toISOString() : null,
        },
      }),
    onSuccess: () => {
      toast.success("Application access activated.");
      setEntitlementUser("");
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const save = useMutation({
    mutationFn: (payload: OperationsUpdateInput) => updateFn({ data: payload }),
    onSuccess: () => {
      toast.success("Application record updated.");
      qc.invalidateQueries({ queryKey: ["operations-applications"] });
      qc.invalidateQueries({ queryKey: ["applications"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Application operations"
        description="Resolve form exceptions, record Teletalk credentials, and update payment confirmation."
      />
      <Surface>
        <h2 className="font-semibold">Activate application subscription</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Billing is not connected yet. Admins can activate access manually using the subscriber’s
          account UUID.
        </p>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-[1fr_220px_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            grant.mutate();
          }}
        >
          <Input
            value={entitlementUser}
            onChange={(event) => setEntitlementUser(event.target.value)}
            placeholder="Subscriber user UUID"
            required
          />
          <Input
            type="date"
            value={validUntil}
            onChange={(event) => setValidUntil(event.target.value)}
            aria-label="Access expiration (leave blank for no expiration)"
          />
          <Button disabled={grant.isPending}>Activate</Button>
        </form>
      </Surface>
      {items.isLoading ? (
        <p className="py-8 text-center text-muted-foreground">Loading queue…</p>
      ) : items.error ? (
        <Surface>
          <p className="text-sm text-destructive">{items.error.message}</p>
        </Surface>
      ) : !items.data?.applications.length ? (
        <Surface>
          <p className="text-sm text-muted-foreground">No open applications.</p>
        </Surface>
      ) : (
        <div className="space-y-4">
          {items.data.applications.map((item: OperationsApplication) => (
            <OperationCard
              key={item.id}
              item={item}
              saving={save.isPending}
              onSave={(payload) => save.mutateAsync(payload)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function OperationCard({
  item,
  saving,
  onSave,
}: {
  item: OperationsApplication;
  saving: boolean;
  onSave: (value: OperationsUpdateInput) => Promise<unknown>;
}) {
  const uploadFn = useServerFn(createApplicantCopyUpload);
  const [status, setStatus] = useState<WorkflowStatus>(item.status as WorkflowStatus);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    item.payment_status as PaymentStatus,
  );
  const [userId, setUserId] = useState(item.external_user_id ?? "");
  const [password, setPassword] = useState("");
  const [postCode, setPostCode] = useState(item.post_code ?? "");
  const [fee, setFee] = useState(
    item.fee_amount_paisa == null ? "" : String(item.fee_amount_paisa),
  );
  const [copyPath, setCopyPath] = useState(item.applicant_copy_path ?? "");
  const [note, setNote] = useState(item.operations_note ?? "");
  const [uploading, setUploading] = useState(false);
  async function uploadCopy(file?: File) {
    if (!file) return;
    if (file.type !== "application/pdf" || file.size > 10 * 1024 * 1024) {
      toast.error("Choose a PDF smaller than 10 MB.");
      return;
    }
    setUploading(true);
    try {
      const signed = await uploadFn({ data: { applicationId: item.id, filename: file.name } });
      const { error } = await supabase.storage
        .from("applicant-copies")
        .uploadToSignedUrl(signed.path, signed.token, file, { contentType: "application/pdf" });
      if (error) throw error;
      setCopyPath(signed.path);
      await onSave({ applicationId: item.id, applicantCopyPath: signed.path });
      toast.success("Applicant copy uploaded privately.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Applicant copy upload failed.");
    } finally {
      setUploading(false);
    }
  }
  return (
    <Surface>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{item.jobs?.title ?? "Job"}</h2>
          <p className="text-sm text-muted-foreground">
            {item.jobs?.organization ?? "Teletalk"} · {item.user_id}
          </p>
          <p className="text-xs text-muted-foreground">
            Application {item.id} · {new Date(item.created_at).toLocaleString()}
          </p>
        </div>
        <span className="rounded-full border px-3 py-1 text-xs">
          {item.status.replaceAll("_", " ")}
        </span>
      </div>
      {item.jobs?.source_url && (
        <p className="mb-3 text-sm">
          <a
            className="text-primary underline"
            href={item.jobs.source_url}
            target="_blank"
            rel="noreferrer"
          >
            Open official application source
          </a>
        </p>
      )}
      <details className="mb-4 rounded-md border p-3">
        <summary className="cursor-pointer text-sm font-medium">
          Review applicant profile data
        </summary>
        <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">
          {JSON.stringify(item.profile_snapshot, null, 2)}
        </pre>
      </details>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1 text-xs text-muted-foreground">
          Workflow status
          <select
            className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground"
            value={status}
            onChange={(e) => setStatus(e.target.value as WorkflowStatus)}
          >
            {[
              "queued",
              "needs_operations",
              "submitting",
              "submitted",
              "awaiting_payment",
              "confirmed",
              "failed",
              "cancelled",
            ].map((value) => (
              <option key={value} value={value}>
                {value.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Payment status
          <select
            className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground"
            value={paymentStatus}
            onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
          >
            {[
              "not_started",
              "fee_request_processing",
              "fee_request_queued",
              "first_sms_sent",
              "processing_pin",
              "confirmation_sms_queued",
              "awaiting_confirmation",
              "paid",
              "failed",
            ].map((value) => (
              <option key={value} value={value}>
                {value.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Teletalk User ID
          <Input value={userId} onChange={(e) => setUserId(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Teletalk password (leave blank to keep current)
          <Input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Post code
          <Input value={postCode} onChange={(e) => setPostCode(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Official fee (paisa)
          <Input inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground sm:col-span-2">
          Applicant copy PDF
          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={uploading}
            onChange={(e) => void uploadCopy(e.target.files?.[0])}
            className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2"
          />
          {copyPath && (
            <span className="block truncate text-xs">Uploaded: {copyPath.split("/").at(-1)}</span>
          )}
        </label>
        <label className="space-y-1 text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">
          Operations note
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      <div className="mt-4 flex justify-end">
        <Button
          disabled={saving || uploading}
          onClick={() =>
            void onSave({
              applicationId: item.id,
              status,
              paymentStatus,
              externalUserId: userId || null,
              password: password || undefined,
              postCode: postCode || null,
              feeAmountPaisa: fee ? Number(fee) : null,
              applicantCopyPath: copyPath || null,
              operationsNote: note || null,
            })
          }
        >
          Save application
        </Button>
      </div>
    </Surface>
  );
}
