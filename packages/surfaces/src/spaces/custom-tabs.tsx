import { Button, Card, Check, Field, IconButton, Popover, Segmented, Textarea, Tile, cn, toast } from "@liberty/ds";
import { ArrowSquareOutIcon, CopyIcon, FileTextIcon, FloppyDiskIcon, LinkSimpleIcon, ListChecksIcon, PencilSimpleIcon, PlusIcon, RocketLaunchIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { CustomSpaceTab, CustomSpaceTabKind } from "../shell/space-tabs";
import type { SpaceBody } from "./model";
import { CUSTOM_PREFIX, domainOf, localId, plural, safeHref } from "./model";
import { Count, PanelEmpty } from "./parts";
import { Prose } from "./prose";

type NewKind = Exclude<CustomSpaceTabKind, "board">;

const KINDS: readonly { readonly kind: NewKind; readonly name: string; readonly line: string; readonly icon: ReactNode }[] = [
  { kind: "page", name: "Page", line: "A Markdown canvas with a live preview", icon: <FileTextIcon size={18} /> },
  { kind: "checklist", name: "Checklist", line: "Rows you tick off, kept with the space", icon: <ListChecksIcon size={18} /> },
  { kind: "links", name: "Links", line: "A curated board of URLs with notes", icon: <LinkSimpleIcon size={18} /> },
];

/** The icon a custom tab wears in the strip. */
export function customTabIcon(kind: CustomSpaceTabKind): ReactNode {
  return kind === "page" ? <FileTextIcon /> : kind === "links" ? <LinkSimpleIcon /> : <ListChecksIcon />;
}

export interface AddTabProps {
  readonly body: SpaceBody;
  /** The release checklist, when its module is installed and this space doesn't show it yet. */
  readonly release: { readonly offer: boolean; show(): void };
  onAdded(tabId: string): void;
}

/** The add-tab button at the end of a space's strip, and the small form it opens. The tab is saved with the space. */
export function AddTab({ body, release, onAdded }: AddTabProps) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<NewKind>("page");
  const called = label.trim();
  const close = () => {
    setOpen(false);
    setLabel("");
    setKind("page");
  };
  return (
    <Popover
      label="Add a tab"
      size="sm"
      align="end"
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else close();
      }}
      trigger={
        <Button variant="ghost" size="xs" icon={<PlusIcon />}>
          Add tab
        </Button>
      }
    >
      <Popover.Header title="Add a tab" meta="Saved with the space" />
      <form
        className="flex flex-col gap-3 px-1.5 pb-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!called) return;
          const id = localId();
          const tab: CustomSpaceTab =
            kind === "page" ? { id, label: called, kind, content: `# ${called}\n\n` } : { id, label: called, kind, content: "", items: [] };
          body.write(`Added the ${called} tab`, (current) => ({ ...current, customTabs: [...current.customTabs, tab] }));
          onAdded(`${CUSTOM_PREFIX}${id}`);
          close();
        }}
      >
        <Field
          label="Tab name"
          placeholder="Tab name, such as Roadmap"
          autoComplete="off"
          maxLength={40}
          value={label}
          onChange={(event) => {
            setLabel(event.target.value);
          }}
          className="w-full"
        />
        <div role="radiogroup" aria-label="Kind of tab" className="flex flex-col gap-1.5">
          {KINDS.map((each) => {
            const chosen = each.kind === kind;
            return (
              <Tile
                key={each.kind}
                role="radio"
                selected={chosen}
                aria-checked={chosen}
                onClick={() => {
                  setKind(each.kind);
                }}
              >
                <span className="flex items-center gap-3">
                  <span aria-hidden="true" className={cn("inline-grid shrink-0", chosen ? "text-ink" : "text-ink-3")}>
                    {each.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body-sm font-medium text-ink">{each.name}</span>
                    <span className="block truncate text-caption text-ink-3">{each.line}</span>
                  </span>
                </span>
              </Tile>
            );
          })}
        </div>
        <Button type="submit" variant="primary" size="sm" icon={<PlusIcon />} disabled={!called}>
          Add tab
        </Button>
      </form>
      {release.offer ? (
        <div className="mt-1.5 border-t border-line px-1.5 pt-2.5 pb-1">
          <Button
            variant="ghost"
            size="sm"
            icon={<RocketLaunchIcon />}
            onClick={() => {
              release.show();
              onAdded("releases");
              close();
            }}
          >
            Show the release checklist
          </Button>
        </div>
      ) : null}
    </Popover>
  );
}

type PageMode = "write" | "preview" | "split";

const PAGE_MODES = [
  { value: "write", label: "Write" },
  { value: "preview", label: "Preview" },
  { value: "split", label: "Split" },
] as const;

function PageCanvas({ tab, save }: { tab: CustomSpaceTab; save: (content: string) => void }) {
  const [draft, setDraft] = useState(tab.content);
  const [mode, setMode] = useState<PageMode>("split");
  const dirty = draft !== tab.content;
  return (
    <Card padding="none">
      <div
        className="flex flex-col"
        onKeyDown={(event) => {
          if (event.key.toLowerCase() === "s" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            if (dirty) save(draft);
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4.5 py-2.5">
          <Segmented
            label="Page layout"
            value={mode}
            options={PAGE_MODES}
            onValueChange={(value) => {
              setMode(value === "write" || value === "preview" ? value : "split");
            }}
          />
          <span className="flex-1" />
          <span className="text-caption text-ink-3 tabular-nums">{dirty ? "Unsaved changes" : "Saved with the space"}</span>
          <Button
            variant={dirty ? "primary" : "secondary"}
            size="sm"
            icon={<FloppyDiskIcon />}
            disabled={!dirty}
            aria-keyshortcuts="Control+S"
            onClick={() => {
              save(draft);
            }}
          >
            {dirty ? "Save" : "Saved"}
          </Button>
        </div>
        <div className={cn("grid", mode === "split" ? "grid-cols-2 @max-split/horizon:grid-cols-1" : "grid-cols-1")}>
          {mode === "preview" ? null : (
            <div className={cn("p-5", mode === "split" && "border-e border-line @max-split/horizon:border-e-0 @max-split/horizon:border-b")}>
              <Textarea
                label={`${tab.label} page`}
                hideLabel
                rows={20}
                value={draft}
                hint="Markdown · Ctrl S saves"
                onChange={(event) => {
                  setDraft(event.target.value);
                }}
              />
            </div>
          )}
          {mode === "write" ? null : (
            <div className="px-7 py-6">
              <Prose text={draft} empty={<p className="text-body text-ink-3">An empty page. Write on the left and it reads here.</p>} />
            </div>
          )}
        </div>
      </div>
    </Card>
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
        <PanelEmpty>No rows yet. Add the first one below.</PanelEmpty>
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
        <PanelEmpty>No links yet. Collect the docs, dashboards and threads this space keeps reaching for.</PanelEmpty>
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

/** A tab you added to this space: a page, a checklist or a links board, saved in the space itself. */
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
    change(`Renamed the tab to ${called}`, (current) => ({ ...current, label: called }));
  };

  const items = tab.items ?? [];
  const kindName = KINDS.find((each) => each.kind === tab.kind)?.name ?? "Checklist";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        {naming === null ? (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <h2 className="truncate text-body-lg font-medium tracking-tight text-ink">{tab.label}</h2>
            <Count>{tab.kind === "page" ? kindName : plural(items.length, tab.kind === "links" ? "link" : "row")}</Count>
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
              label="Tab name"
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
            body.write(`Removed the ${tab.label} tab`, (current) => ({ ...current, customTabs: current.customTabs.filter((each) => each.id !== tab.id) }));
            onRemoved();
          }}
        >
          {confirming ? "Remove for good" : "Remove tab"}
        </Button>
      </div>
      {tab.kind === "page" ? (
        <PageCanvas
          key={tab.id}
          tab={tab}
          save={(content) => {
            change(`Saved ${tab.label}`, (current) => ({ ...current, content }));
          }}
        />
      ) : tab.kind === "links" ? (
        <LinksCanvas tab={tab} setItems={setItems} />
      ) : (
        <ChecklistCanvas tab={tab} setItems={setItems} />
      )}
    </div>
  );
}
