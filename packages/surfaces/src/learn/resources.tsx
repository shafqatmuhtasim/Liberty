import { useItems } from "@liberty/client";
import { Button, Field, IconButton, toast } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { archive, create, edit } from "@liberty/domain";
import { ArchiveIcon, BookOpenTextIcon, CopyIcon, PlusIcon, TrayArrowDownIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import type { TrackModel } from "./model";
import { resourceTag } from "./model";
import { Panel, PanelEmpty } from "./parts";

type Curiosity = Item<"curiosity">;

function safeHref(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

const domainOf = (url: string | null) => {
  const href = safeHref(url);
  return href ? new URL(href).hostname.replace(/^www\./, "") : null;
};

function ResourceRow({ link, filed, trackId }: { link: Curiosity; filed: boolean; trackId: TrackModel["track"]["id"] }) {
  const commit = useCommit();
  const href = safeHref(link.fields.url);
  const domain = domainOf(link.fields.url);
  return (
    <li className="arrive flex items-center gap-3 border-t border-line py-2.5 ps-4 pe-2.5 first:border-t-0">
      <BookOpenTextIcon size={15} aria-hidden="true" className="shrink-0 text-ink-3" />
      <div className="min-w-0 flex-1">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="block truncate text-body-sm font-medium text-ink underline decoration-transparent underline-offset-3 transition-[text-decoration-color] duration-hover ease-out hover-fine:decoration-line-2-more"
          >
            {link.fields.title}
          </a>
        ) : (
          <p className="truncate text-body-sm font-medium text-ink">{link.fields.title}</p>
        )}
        <p className="truncate text-caption text-ink-3">{domain ?? "No link"}</p>
      </div>
      {filed ? (
        <>
          {href ? (
            <IconButton
              label={`Copy link to ${link.fields.title}`}
              icon={<CopyIcon />}
              onClick={() => {
                navigator.clipboard
                  .writeText(href)
                  .then(() => {
                    toast("Link copied");
                  })
                  .catch(() => {
                    toast("Couldn’t reach the clipboard.");
                  });
              }}
            />
          ) : null}
          <IconButton label={`Archive ${link.fields.title}`} icon={<ArchiveIcon />} onClick={() => void commit(`Archived ${link.fields.title}`, archive(link))} />
        </>
      ) : (
        <IconButton
          label={`File ${link.fields.title} under this track`}
          icon={<TrayArrowDownIcon />}
          onClick={() => void commit(`Filed ${link.fields.title} under this track`, edit(link, {}, resourceTag(trackId)))}
        />
      )}
    </li>
  );
}

function AddResource({ model }: { model: TrackModel }) {
  const commit = useCommit();
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const typed = url.trim();
  const href = typed ? safeHref(/^[a-z]+:/i.test(typed) ? typed : `https://${typed}`) : null;
  const bad = typed !== "" && href === null;
  return (
    <form
      aria-label="Add a study resource"
      className="arrive flex flex-col gap-2 border-b border-line bg-sunken px-3.5 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        const called = title.trim() || domainOf(href) || "";
        if (!called || bad) return;
        setTitle("");
        setUrl("");
        void commit(`Saved ${called} for ${model.track.fields.goal}`, create("curiosity", null, { title: called, url: href }, resourceTag(model.track.id)));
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
        className="w-full"
      />
      <div className="flex items-center gap-2">
        <Field
          label="Title"
          placeholder="Paper, talk or chapter"
          autoComplete="off"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          className="min-w-0 flex-1"
        />
        <Button type="submit" variant="secondary" size="sm" disabled={bad || (!title.trim() && !href)}>
          Add
        </Button>
      </div>
      {bad ? <p className="text-caption text-attention-text">Only web links open from here.</p> : null}
    </form>
  );
}

/** What you study from for this track, and loose curiosities you can file under it. Reading never moves mastery. */
export function Resources({ model }: { model: TrackModel }) {
  const links = useItems("curiosity");
  const [adding, setAdding] = useState(false);
  const tag = resourceTag(model.track.id);
  const filed = links.filter((link) => link.body.trim() === tag);
  const loose = links.filter((link) => link.spaceId === null && !link.body.trim().startsWith("learn:")).slice(0, 5);
  return (
    <div className="flex min-w-0 flex-col gap-10">
      <Panel
        title="Study resources"
        count={filed.length}
        actions={
          <Button
            variant="ghost"
            size="xs"
            icon={<PlusIcon />}
            aria-expanded={adding}
            onClick={() => {
              setAdding(!adding);
            }}
          >
            {adding ? "Done" : "Add"}
          </Button>
        }
      >
        {adding ? <AddResource model={model} /> : null}
        {filed.length > 0 ? (
          <ul aria-label="Study resources" className="flex flex-col">
            {filed.map((link) => (
              <ResourceRow key={link.id} link={link} filed trackId={model.track.id} />
            ))}
          </ul>
        ) : (
          <PanelEmpty>Nothing filed yet. Reading alone never moves mastery; log a rep after you study.</PanelEmpty>
        )}
      </Panel>
      {loose.length > 0 ? (
        <Panel title="Unfiled" count={loose.length}>
          <ul aria-label="Unfiled curiosities" className="flex flex-col">
            {loose.map((link) => (
              <ResourceRow key={link.id} link={link} filed={false} trackId={model.track.id} />
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}
