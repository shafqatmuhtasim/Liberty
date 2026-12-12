import type { ArtifactKind, StreamRef } from "@liberty/domain";
import { ARTIFACT_KIND_LABEL } from "@liberty/domain";
import { Button, Card, CodeIcon, DocIcon, Field, JewelTile, LayersIcon, NavItem, PlusIcon, PulseIcon, Segmented, Select, SparkIcon, TableIcon, ToneTag, cn } from "@liberty/ds";
import type { IconComponent, JewelTone } from "@liberty/ds";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePanelFocus } from "../../shell/context";
import { Empty } from "../../shell/parts";
import { Well } from "../parts";
import { WorkspacePanel } from "../workspace";
import { createArtifact, draftNew, listArtifacts } from "../../shell/artifacts/api";
import { ArtifactDetail } from "../../shell/artifacts/detail";
import { Editor } from "../../shell/artifacts/editor";
import type { ArtifactSummaryWire } from "../../shell/artifacts/model";
import { KIND_FILTERS, conversationKey, importFile, when } from "../../shell/artifacts/model";

interface NewOutput {
  readonly kind: ArtifactKind;
  readonly title: string;
  readonly body: string;
  readonly origin: "user" | "liber" | "import";
  readonly author: "user" | "assistant";
  readonly notice: string;
}

const SCOPES = [
  { value: "all", label: "All" },
  { value: "here", label: "This conversation" },
] as const;

const spaceOf = (stream: StreamRef): string | null => (stream.stream === "companion" ? null : stream.spaceId);

function Compose({ onNew }: { onNew: (n: NewOutput) => void }) {
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const ask = async () => {
    setBusy(true);
    const res = await draftNew(text);
    setBusy(false);
    if (!res.ok) return setMessage(res.error);
    setMessage(null);
    setAsking(false);
    setText("");
    onNew({ kind: res.value.draft.format, title: res.value.draft.title, body: res.value.draft.body, origin: "liber", author: "assistant", notice: "This is Liber’s draft. Review it, then save it to keep it in Library." });
  };

  const bring = async (f: File) => {
    const parsed = importFile(f.name, await f.text());
    if ("error" in parsed) return setMessage(parsed.error);
    setMessage(null);
    onNew({ ...parsed, origin: "import", author: "user", notice: `Imported from ${f.name}. Check it, then save it.` });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          icon={<SparkIcon />}
          onClick={() => {
            setAsking((open) => !open);
          }}
        >
          Ask Liber
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon={<PlusIcon />}
          onClick={() => {
            onNew({ kind: "document", title: "Untitled", body: "# Untitled\n\n", origin: "user", author: "user", notice: "" });
          }}
        >
          New
        </Button>
        <input
          ref={file}
          type="file"
          hidden
          accept=".md,.markdown,.txt,.csv,.json,.html,.htm"
          onChange={(event) => {
            const f = event.target.files?.[0];
            event.target.value = "";
            if (f) void bring(f);
          }}
        />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            file.current?.click();
          }}
        >
          Import
        </Button>
      </div>
      {asking ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() !== "" && !busy) void ask();
          }}
        >
          <Field
            label="What should Liber make?"
            placeholder="A pricing calculator for Zitemaker"
            autoComplete="off"
            maxLength={1500}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
            className="w-full"
          />
          <Button type="submit" variant="primary" size="sm" loading={busy} disabled={text.trim() === ""}>
            Draft it
          </Button>
        </form>
      ) : null}
      {message !== null ? <p role="alert" className="text-label text-attention-text">{message}</p> : null}
    </div>
  );
}

/** The file type at a glance: blue reads, emerald counts, violet shows. */
const KIND_MARK: Readonly<Record<ArtifactKind, { readonly tone: JewelTone; readonly Icon: IconComponent }>> = {
  document: { tone: "blue", Icon: DocIcon },
  table: { tone: "emerald", Icon: TableIcon },
  sheet: { tone: "emerald", Icon: TableIcon },
  slides: { tone: "violet", Icon: LayersIcon },
  chart: { tone: "violet", Icon: PulseIcon },
  prototype: { tone: "violet", Icon: CodeIcon },
};

function Row({ item, current, onOpen }: { item: ArtifactSummaryWire; current: boolean; onOpen: () => void }) {
  const { tone, Icon } = KIND_MARK[item.kind];
  return (
    <li>
      <NavItem
        label={item.title}
        icon={
          <JewelTile tone={tone}>
            <Icon filled />
          </JewelTile>
        }
        current={current}
        surface="canvas"
        trailing={item.needsReview ? <ToneTag size="xs" tone="amber">Review</ToneTag> : ARTIFACT_KIND_LABEL[item.kind]}
        onClick={onOpen}
      />
    </li>
  );
}

/**
 * Library: every output Liber made or you saved, found by title or words, type, or the conversation it came from.
 * One identity per output, so the same link opens it from chat, a Space or here.
 */
export function LibraryPanel({ stream }: { stream: StreamRef }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [scope, setScope] = useState<"all" | "here">("all");
  const [review, setReview] = useState(false);
  const [items, setItems] = useState<readonly ArtifactSummaryWire[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { focus, focusObject } = usePanelFocus();
  const selected = focus.panel === "library" ? focus.artifact : null;
  const [creating, setCreating] = useState<NewOutput | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      void listArtifacts({ q: query.trim(), kind, review, ...(scope === "here" ? { conversation: conversationKey(stream) } : {}) }).then((res) => {
        if (!live) return;
        setError(res.ok ? null : res.error);
        setItems(res.ok ? res.value.items : []);
        setNext(res.ok ? res.value.next : null);
      });
    }, query === "" ? 0 : 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, kind, scope, review, stream, tick]);

  // The shell holds which output is open and keeps the address in step, so a link, a reload and a click agree.
  const open = useCallback(
    (id: string | null) => {
      focusObject("artifact", id);
      setCreating(null);
    },
    [focusObject],
  );

  const more = async () => {
    if (next === null) return;
    const res = await listArtifacts({ q: query.trim(), kind, review, after: next, ...(scope === "here" ? { conversation: conversationKey(stream) } : {}) });
    if (res.ok) {
      setItems((cur) => [...(cur ?? []), ...res.value.items]);
      setNext(res.value.next);
    }
  };

  const reload = useCallback(() => {
    setTick((n) => n + 1);
  }, []);
  const showDetail = selected !== null || creating !== null;

  return (
    <div className="grid min-h-0 w-full flex-1 grid-cols-1 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <aside aria-label="Library" className={cn("flex min-h-0 flex-col gap-3 border-line px-4 py-4 lg:border-e", showDetail && "max-lg:hidden")}>
        <Compose
          onNew={(n) => {
            setCreating(n);
            focusObject("artifact", null);
          }}
        />
        <Field
          label="Search Library"
          type="search"
          placeholder="Search"
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          className="w-full"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Select label="Type" size="sm" value={kind} onValueChange={setKind} options={KIND_FILTERS.map((k) => ({ value: k.value, label: k.label }))} />
          <Segmented label="Scope" value={scope} options={SCOPES} onValueChange={(v) => setScope(v === "here" ? "here" : "all")} />
          <Button variant={review ? "secondary" : "ghost"} size="xs" aria-pressed={review} onClick={() => setReview((r) => !r)}>
            Needs review
          </Button>
        </div>
        <nav aria-label="Outputs" className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-0.5 scrollbar-quiet">
          {items !== null && items.length > 0 ? (
            <Card padding="sm">
              <ul className="flex flex-col gap-0.5">
                {items.map((item) => (
                  <Row
                    key={item.id}
                    item={item}
                    current={selected === item.id}
                    onOpen={() => {
                      open(item.id);
                    }}
                  />
                ))}
              </ul>
            </Card>
          ) : null}
          {items !== null && items.length === 0 ? <Well>{error ?? (query || kind || review || scope === "here" ? "Nothing matches." : "Nothing here yet. Ask Liber to make something.")}</Well> : null}
          {next !== null ? (
            <Button variant="ghost" size="sm" onClick={() => void more()}>
              Show more
            </Button>
          ) : null}
        </nav>
        <p className="px-1 text-caption text-ink-3 tabular-nums">{items ? `${String(items.length)} shown${items[0] ? `, latest ${when(items[0].updatedAt)}` : ""}` : "Loading."}</p>
      </aside>

      <section className={cn("flex min-h-0 min-w-0 flex-col", !showDetail && "max-lg:hidden")}>
        {creating ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 px-6 py-5">
            <Button variant="ghost" size="xs" className="self-start lg:hidden" onClick={() => setCreating(null)}>
              Library
            </Button>
            <Editor
              kind={creating.kind}
              initialTitle={creating.title}
              initialBody={creating.body}
              saveLabel="Save to Library"
              notice={creating.notice ? <p className="text-label text-ink-2">{creating.notice}</p> : undefined}
              onDiscard={() => setCreating(null)}
              onSave={async (title, body) => {
                const res = await createArtifact({ kind: creating.kind, title, body, stream, spaceId: spaceOf(stream), origin: creating.origin, author: creating.author });
                if (!res.ok) return { ok: false, error: res.error };
                reload();
                open(res.value.artifact.id);
                return { ok: true };
              }}
            />
          </div>
        ) : selected ? (
          <ArtifactDetail
            id={selected}
            fileTools={(attach) => <details className="py-3">
              <summary className="cursor-pointer text-body-sm text-ink">Process files in Workspace</summary>
              <WorkspacePanel attach={attach} />
            </details>}
            onClose={() => {
              open(null);
            }}
            onChanged={reload}
          />
        ) : (
          <div className="grid min-h-0 place-items-center p-8">
            <Empty icon={<DocIcon />} title="Pick an output" line="Open one to preview it, edit it, ask Liber to revise it, or download it." />
          </div>
        )}
      </section>
    </div>
  );
}
