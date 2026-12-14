import { browserDevice } from "@liberty/client";
import { Button, Card, GlobeIcon, ShieldAlertIcon, ToneTag } from "@liberty/ds";
import { useState } from "react";
import { useSplit } from "./split-context";

/** Live isolated Playwright browser tab inside Split View with 1-tap owner approval controls for sensitive actions. */
export function SplitBrowser({ id }: { readonly id: string }) {
  const split = useSplit();
  const frame = split.getBrowserFrame(id);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!frame) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <span className="text-ink-3" aria-hidden="true">
          <GlobeIcon size={20} />
        </span>
        <p className="text-label text-ink-3">Waiting for browser frame…</p>
      </div>
    );
  }

  const approval = frame.approval;

  const decide = async (approvalId: string, decision: "approve" | "deny") => {
    setBusyId(approvalId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/browser/approvals/${encodeURIComponent(approvalId)}/${decision}`, {
        method: "POST",
        headers: { "x-liberty-device": browserDevice(), "content-type": "application/json" },
        body: "{}",
      });
      if (!res.ok) {
        setError(`Could not ${decision} action (HTTP ${String(res.status)}).`);
        return;
      }
      split.recordBrowserFrame({
        ...frame,
        approval: approval ? { ...approval, status: decision === "approve" ? "approved" : "denied" } : undefined,
      });
    } catch {
      setError("Could not reach Liberty server to submit approval.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-4">
      <header className="flex min-w-0 items-center justify-between gap-2 px-1">
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-sm text-ink">{frame.title || "Browser session"}</p>
          <p className="truncate text-caption text-ink-3">{frame.url}</p>
        </div>
        <ToneTag tone={approval?.status === "pending" ? "amber" : "blue"} size="xs" dot>
          {approval?.status === "pending" ? "Approval needed" : "Isolated Chromium"}
        </ToneTag>
      </header>

      {approval?.status === "pending" ? (
        <Card variant="inset" padding="md" role="alert" className="flex flex-col gap-2.5">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 shrink-0 text-attention-text" aria-hidden="true">
              <ShieldAlertIcon size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body-sm text-ink">{approval.reason}</p>
              <p className="truncate text-caption text-ink-3">
                {`Action: ${approval.action} · Target: ${approval.targetLabel}`}
              </p>
            </div>
          </div>
          {error ? <p className="text-caption text-danger-text">{error}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              loading={busyId === approval.approvalId}
              disabled={busyId !== null}
              onClick={() => {
                void decide(approval.approvalId, "approve");
              }}
            >
              Allow once
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={busyId !== null}
              onClick={() => {
                void decide(approval.approvalId, "deny");
              }}
            >
              Deny
            </Button>
          </div>
        </Card>
      ) : null}

      <Card variant="well" padding="sm" clip className="flex min-h-0 flex-1 items-start justify-center">
        {frame.imageBase64 ? (
          <img
            src={`data:image/jpeg;base64,${frame.imageBase64}`}
            alt={frame.title || frame.url || "Live browser frame"}
            className="h-auto max-w-full rounded-control object-contain"
          />
        ) : (
          <p className="p-6 text-label text-ink-3">No screenshot available.</p>
        )}
      </Card>
    </div>
  );
}
