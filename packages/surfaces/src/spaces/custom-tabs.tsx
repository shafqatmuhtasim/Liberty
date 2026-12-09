import { Button, Card, Check, Field, IconButton, Segmented, Textarea, cn, toast } from "@liberty/ds";
import { ArrowSquareOutIcon, CopyIcon, FileTextIcon, FloppyDiskIcon, LinkSimpleIcon, ListChecksIcon, PencilSimpleIcon, PlusIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { CustomSpaceTab, CustomSpaceTabKind } from "../shell/space-tabs";
import type { SpaceBody } from "./model";
import { domainOf, localId, plural, safeHref } from "./model";
import { PanelEmpty } from "./parts";
import { Prose } from "./prose";

/** The icon a page wears in the docs library. */
export function customTabIcon(kind: CustomSpaceTabKind, size = 16): ReactNode {
  return kind === "page" ? <FileTextIcon size={size} /> : kind === "links" ? <LinkSimpleIcon size={size} /> : <ListChecksIcon size={size} />;
}

/** How much a page holds, in a word or two. */
export function pageMeta(tab: CustomSpaceTab): string {
  const items = tab.items ?? [];
  if (tab.kind === "page") return "Page";
  if (tab.kind === "links") return plural(items.length, "link");
  return `${String(items.filter((item) => item.done).length)}/${String(items.length)}`;
}

type PageMode = "write" | "preview" | "split";

const PAGE_MODES = [
  { value: "write", label: "Write" },
  { value: "preview", label: "Preview" },
  { value: "split", label: "Split" },
] as const;

/** A Markdown page, written beside its preview. Ctrl S saves; leaving the page saves too. */
function PageCanvas({ tab, save, bar }: { tab: CustomSpaceTab; save: (content: string) => void; bar: (tools: ReactNode) => ReactNode }) {
  const [draft, setDraft] = useState(tab.content);
  const [mode, setMode] = useState<PageMode>("split");
  // What was last sent, so a blur and the unmount that follows it never save the same words twice.
  const [sent, setSent] = useState<string | null>(null);
  const dirty = draft !== tab.content && draft !== sent;
  const latest = useRef({ draft, dirty, save });
  latest.current = { draft, dirty, save };
  const keep = () => {
    if (!latest.current.dirty) return;
    latest.current.save(latest.current.draft);
    latest.current.dirty = false;
    setSent(latest.current.draft);
  };
  useEffect(() => {
    const last = latest;
    return () => {
      if (last.current.dirty) last.current.save(last.current.draft);
    };
  }, []);
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.key.toLowerCase() === "s" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          keep();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) keep();
      }}
    >
      {bar(
        <>
          <Segmented
            label="Page layout"
            value={mode}
            options={PAGE_MODES}
            onValueChange={(value) => {
              setMode(value === "write" || value === "preview" ? value : "split");
            }}
          />
          <Button variant={dirty ? "primary" : "ghost"} size="sm" icon={<FloppyDiskIcon />} disabled={!dirty} aria-keyshortcuts="Control+S" onClick={keep}>
            {dirty ? "Save" : "Saved"}
          </Button>
        </>,
      )}
      <div className={cn("grid min-h-0 flex-1", mode === "split" ? "grid-cols-2 @max-split/horizon:grid-cols-1" : "grid-cols-1")}>
        {mode === "preview" ? null : (
          <div className={cn("flex min-h-0 flex-col overflow-y-auto px-6 py-5 scrollbar-quiet", mode === "split" && "border-e border-line @max-split/horizon:border-e-0 @max-split/horizon:border-b")}>
            <Textarea
              label={`${tab.label} page`}
              hideLabel
              fill
              rows={12}
              value={draft}
              hint="Markdown · Ctrl+S saves"
              onChange={(event) => {
                setDraft(event.target.value);
              }}
            />
          </div>
        )}
        {mode === "write" ? null : (
          <div className="min-h-0 overflow-y-auto px-8 py-7 scrollbar-quiet">
            <Prose text={draft} empty={<p className="text-body text-ink-3">Empty page.</p>} />
          </div>
        )}
      </div>
    </div>
  );
}

type Row = NonNullable<CustomSpaceTab["items"]>[number];

function ChecklistCanvas({ tab, setItems }: { tab: CustomSpaceTab; setItems: (done: string, items: readonly Row[]) => void }) {
  const [text, setText] = useState("");
  const items = tab.items ?? [];
  const done = items.filter((item) => item.done).length;
  const share = items.length === 0 ? 0 : Math.round((done / items.length) * 100);
  return (
    <Card padding="none" clip>
      <div className="flex items-center gap-3 border-b border-line px-4.5 py-3">
        <p className="text-body-sm font-medium text-ink tabular-nums">
          {done} of {items.length} done
        </p>
        <div aria-hidden="true" className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-track">
          {/* The fill's width is the share done, worked out as you tick. */}
          <div className="h-full rounded-full bg-positive transition-[width] duration-ring ease-out" style={{ width: `${String(share)}%` }} />
        </div>
        <span className="text-caption text-ink-3 tabular-nums">{share}%</span>
      </div>
      {items.length > 0 ? (
        <ul aria-label={tab.label} className="flex flex-col">
          {items.map((item) => (
            <li key={item.id} className="flex min-h-13 items-center gap-3.5 border-t border-line py-2 ps-4.5 pe-2.5 first:border-t-0">
              <Check
                label={`Mark done: ${item.text}`}
                checked={item.done}
                onCheckedChange={(next) => {
                  setItems(
                    next === true ? `Ticked “${item.text}”` : `Unticked “${item.text}”`,
                    items.map((each) => (each.id === item.id ? { ...each, done: next === true } : each)),
                  );
                }}
              />
              <span className={cn("min-w-0 flex-1 text-body text-pretty wrap-break-word", item.done ? "text-ink-3 line-through decoration-line-2" : "text-ink")}>{item.text}</span>
              <IconButton
                label={`Delete “${item.text}”`}
                icon={<TrashIcon />}
                onClick={() => {
                  setItems(
                    `Deleted “${item.text}”`,
                    items.filter((each) => each.id !== item.id),
                  );
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        <PanelEmpty>No items yet.</PanelEmpty>
      )}
      <form
        className="flex items-center gap-2 border-t border-line px-3.5 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          const row = text.trim();
          if (!row) return;
          setText("");
          setItems(`Added “${row}”`, [...items, { id: localId(), text: row, done: false }]);
        }}
      >
        <Field
          label={`Add to ${tab.label}`}
          placeholder="Add a row"
          autoComplete="off"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          className="min-w-0 flex-1"
        />
        <Button type="submit" variant="secondary" size="sm" disabled={!text.trim()}>
          Add
        </Button>
      </form>
    </Card>
  );
}

/** A link row keeps its address on the first line of its text and your note after it. */
const splitLink = (text: string) => {
  const at = text.indexOf("\n");
  return at === -1 ? { url: text, note: "" } : { url: text.slice(0, at), note: text.slice(at + 1) };
};

function LinksCanvas({ tab, setItems }: { tab: CustomSpaceTab; setItems: (done: string, items: readonly Row[]) => void }) {
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const items = tab.items ?? [];
  const typed = url.trim();
  const href = typed ? safeHref(/^[a-z]+:/i.test(typed) ? typed : `https://${typed}`) : null;
  return (
    <Card padding="none" clip>
      {items.length > 0 ? (
        <ul aria-label={tab.label} className="grid grid-cols-2 @max-split/horizon:grid-cols-1">
          {items.map((item) => {
            const link = splitLink(item.text);
            const open = safeHref(link.url);
            return (
              <li key={item.id} className="flex items-start gap-3 border-b border-line py-3.5 ps-4.5 pe-2.5 odd:border-e @max-split/horizon:odd:border-e-0">
                <span aria-hidden="true" className="mt-0.5 inline-grid size-8 shrink-0 place-items-center rounded-xs bg-sunken text-ink-3 shadow-hairline">
                  <LinkSimpleIcon size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm font-medium text-ink">{domainOf(link.url) ?? link.url}</p>
                  {link.note ? <p className="mt-0.5 line-clamp-2 text-label text-ink-2">{link.note}</p> : <p className="mt-0.5 truncate text-caption text-ink-3">{link.url}</p>}
                </div>
                {open ? (
                  <>
                    <IconButton
                      label={`Copy ${link.url}`}
                      icon={<CopyIcon />}
                      onClick={() => {
                        navigator.clipboard
                          .writeText(open)
                          .then(() => {
                            toast("Link copied");
                          })
                          .catch(() => {
                            toast("Couldn’t reach the clipboard.");
                          });
                      }}
                    />
                    <IconButton
                      label={`Open ${link.url}`}
                      icon={<ArrowSquareOutIcon />}
                      onClick={() => {
                        window.open(open, "_blank", "noopener,noreferrer");
                      }}
                    />
                  </>
                ) : null}
                <IconButton
                  label={`Remove ${link.url}`}
                  icon={<TrashIcon />}
                  onClick={() => {
                    setItems(
                      "Removed a link",
                      items.filter((each) => each.id !== item.id),
                    );
                  }}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <PanelEmpty>No links yet.</PanelEmpty>
      )}
      <form
        className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] items-center gap-2 border-t border-line bg-sunken p-3.5 @max-split/horizon:grid-cols-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (!href) return;
          setUrl("");
          setNote("");
          setItems(`Added ${domainOf(href) ?? "a link"}`, [...items, { id: localId(), text: note.trim() ? `${href}\n${note.trim()}` : href, done: false }]);
        }}
      >
        <Field
          label="Link"
          type="url"
          inputMode="url"
          placeholder="https://"
          autoComplete="off"
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
          }}
        />
        <Field
          label="Note"
          placeholder="Why it matters"
          autoComplete="off"
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
        <Button type="submit" variant="secondary" size="sm" icon={<PlusIcon />} disabled={!href}>
          Add link
        </Button>
      </form>
    </Card>
  );
}

const CONFIRM_MS = 3200;

export interface CustomTabViewProps {
  readonly tab: CustomSpaceTab;
  readonly body: SpaceBody;
  onRemoved(): void;
}

/** A page you added to this space (a Markdown page, a checklist or a link board), open in the docs studio. */
export function CustomTabView({ tab, body, onRemoved }: CustomTabViewProps) {
  const [confirming, setConfirming] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => {
      setConfirming(false);
    }, CONFIRM_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [confirming]);

  const change = (done: string, next: (current: CustomSpaceTab) => CustomSpaceTab) => {
    body.write(done, (current) => ({ ...current, customTabs: current.customTabs.map((each) => (each.id === tab.id ? next(each) : each)) }));
  };
  const setItems = (done: string, items: readonly Row[]) => {
    change(done, (current) => ({ ...current, items }));
  };
  const rename = () => {
    const called = naming?.trim();
    setNaming(null);
    if (!called || called === tab.label) return;
    change(`Renamed the page to ${called}`, (current) => ({ ...current, label: called }));
  };

  const bar = (tools: ReactNode = null) => (
    <div className="flex min-h-15 flex-wrap items-center gap-x-3 gap-y-2.5 border-b border-line px-6 py-3 @max-room-narrow/horizon:px-4">
      {naming === null ? (
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span aria-hidden="true" className="inline-grid shrink-0 text-ink-3">
            {customTabIcon(tab.kind)}
          </span>
          <h2 className="truncate text-body-lg font-medium tracking-tight text-ink">{tab.label}</h2>
          <IconButton
            label={`Rename ${tab.label}`}
            icon={<PencilSimpleIcon />}
            onClick={() => {
              setNaming(tab.label);
            }}
          />
        </div>
      ) : (
        <form
          className="flex min-w-0 flex-1 items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            rename();
          }}
        >
          <Field
            label="Page name"
            autoComplete="off"
            maxLength={40}
            value={naming}
            onChange={(event) => {
              setNaming(event.target.value);
            }}
            className="w-64 min-w-0"
          />
          <Button type="submit" variant="secondary" size="sm" disabled={!naming.trim()}>
            Rename
          </Button>
          <IconButton
            label="Keep the name"
            icon={<XIcon />}
            onClick={() => {
              setNaming(null);
            }}
          />
        </form>
      )}
      {tools}
      <Button
        variant={confirming ? "danger" : "ghost"}
        size="sm"
        icon={<TrashIcon />}
        onClick={() => {
          if (!confirming) {
            setConfirming(true);
            return;
          }
          setConfirming(false);
          body.write(`Removed the ${tab.label} page`, (current) => ({ ...current, customTabs: current.customTabs.filter((each) => each.id !== tab.id) }));
          onRemoved();
        }}
      >
        {confirming ? "Remove for good" : "Remove"}
      </Button>
    </div>
  );

  if (tab.kind === "page") {
    return (
      <PageCanvas
        key={tab.id}
        tab={tab}
        bar={bar}
        save={(content) => {
          change(`Saved ${tab.label}`, (current) => ({ ...current, content }));
        }}
      />
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {bar()}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-7 scrollbar-quiet @max-room-narrow/horizon:px-4">
        <div className="mx-auto w-full max-w-split">{tab.kind === "links" ? <LinksCanvas tab={tab} setItems={setItems} /> : <ChecklistCanvas tab={tab} setItems={setItems} />}</div>
      </div>
    </div>
  );
}
