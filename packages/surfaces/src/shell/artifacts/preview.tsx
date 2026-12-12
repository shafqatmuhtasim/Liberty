import type { ArtifactKind } from "@liberty/domain";
import { INTERACTIVE_SANDBOX, STATIC_SANDBOX, renderDocument } from "@liberty/domain";
import { Button, Card, PlayIcon, ShieldIcon, cn } from "@liberty/ds";
import { useMemo, useState } from "react";
import { DocumentProse } from "./document-prose";
import type { Label } from "./model";

/*
 * Every preview is a sandboxed frame with its own opaque origin, built from the words alone (srcdoc). A static format
 * runs nothing at all. A prototype may run script, but its frame has no `allow-same-origin`, so it cannot read
 * Liberty's page, storage or cookies; its document carries a policy that blocks every network request; and it starts
 * only when the owner presses Run. Nothing from Liberty is ever passed in.
 */

export interface PreviewProps {
  readonly kind: ArtifactKind;
  readonly title: string;
  readonly body: string;
  readonly label: Label;
  /** Changes when the words do, so a running prototype starts over instead of carrying stale state. */
  readonly version: string;
  readonly className?: string;
}

function Frame({ srcDoc, sandbox, title, className }: { srcDoc: string; sandbox: string; title: string; className?: string }) {
  return (
    <Card variant="raised" padding="none" clip className="size-full min-h-96">
      <iframe
        title={title}
        sandbox={sandbox}
        srcDoc={srcDoc}
        referrerPolicy="no-referrer"
        allow=""
        loading="lazy"
        className={cn("size-full min-h-96 bg-white", className)}
      />
    </Card>
  );
}

function RunGate({ external, onRun }: { external: boolean; onRun: () => void }) {
  return (
    <Card variant="inset" padding="lg">
      <div className="grid min-h-60 place-items-center text-center">
        <div className="flex max-w-96 flex-col items-center gap-3">
          <ShieldIcon size={20} />
          <p className="text-subhead">Interactive preview</p>
          <p className="text-label text-ink-3">
            It runs in an isolated frame with no network and no access to Liberty or your data.
            {external ? " It was made from outside text, so read its source before you run it." : ""}
          </p>
          <Button variant="primary" size="sm" icon={<PlayIcon />} onClick={onRun}>
            Run preview
          </Button>
        </div>
      </div>
    </Card>
  );
}

export function PreviewFrame({ kind, title, body, label, version, className }: PreviewProps) {
  const [ran, setRan] = useState<string | null>(null);
  const doc = useMemo(() => (kind === "document" ? "" : renderDocument(kind, title, body)), [kind, title, body]);
  if (kind === "document") {
    return <DocumentProse markdown={body} title={title} {...(className ? { className } : {})} />;
  }
  if (kind !== "prototype") return <Frame key={version} srcDoc={doc} sandbox={STATIC_SANDBOX} title={`${title} preview`} {...(className ? { className } : {})} />;
  if (ran !== version) {
    return (
      <RunGate
        external={label === "external"}
        onRun={() => {
          setRan(version);
        }}
      />
    );
  }
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-caption text-ink-3">
        <span>Running with no network. Nothing it does is saved.</span>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            setRan(null);
          }}
        >
          Stop
        </Button>
      </div>
      <Frame key={version} srcDoc={doc} sandbox={INTERACTIVE_SANDBOX} title={`${title} interactive preview`} {...(className ? { className } : {})} />
    </div>
  );
}

export function SourceView({ body }: { body: string }) {
  return (
    <Card variant="inset" padding="md">
      <pre className="max-h-full min-h-60 overflow-auto text-code whitespace-pre-wrap text-ink-2 scrollbar-quiet">{body}</pre>
    </Card>
  );
}
