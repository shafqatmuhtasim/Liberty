import { Button, Field, IconButton, Monogram, toast } from "@liberty/ds";
import { archive, create } from "@liberty/domain";
import { ArchiveIcon, CopyIcon, LinkSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import type { Curiosity, Person, Space } from "./model";
import { domainOf, newestFirst, safeHref } from "./model";
import { Panel, PanelEmpty } from "./parts";

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "?";

function AddToggle({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <Button variant="ghost" size="xs" icon={<PlusIcon />} aria-expanded={open} onClick={onToggle}>
      {open ? "Done" : label}
    </Button>
  );
}

function PersonRow({ person }: { person: Person }) {
  const commit = useCommit();
  const { name, role } = person.fields;
  return (
    <li className="arrive flex items-start gap-3 border-t border-line py-3 ps-4 pe-2.5 first:border-t-0">
      <Monogram size="sm">{initials(name)}</Monogram>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm font-medium text-ink">
          {name}
          {role ? <span className="font-regular text-ink-3"> · {role}</span> : null}
        </p>
        {person.body ? <p className="mt-0.5 line-clamp-2 text-label text-pretty text-ink-2">{person.body}</p> : null}
      </div>
      <IconButton
        label={`Archive ${name}`}
        icon={<ArchiveIcon />}
        onClick={() => {
          void commit(`Archived ${name}`, archive(person));
        }}
      />
    </li>
  );
}

function AddPerson({ space }: { space: Space }) {
  const commit = useCommit();
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  return (
    <form
      aria-label="Add a person"
      className="arrive grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 border-b border-line bg-sunken px-3.5 py-3 @max-room-narrow/horizon:grid-cols-1"
      onSubmit={(event) => {
        event.preventDefault();
        const who = name.trim();
        if (!who) return;
        setName("");
        setRole("");
        void commit(`Added ${who}`, create("person", space.id, { name: who, role: role.trim() || null }, ""));
      }}
    >
      <Field
        label="Name"
        placeholder="Name"
        autoComplete="off"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <Field
        label="Role"
        placeholder="Role"
        autoComplete="off"
        value={role}
        onChange={(event) => {
          setRole(event.target.value);
        }}
      />
      <Button type="submit" variant="secondary" size="sm" disabled={!name.trim()}>
        Add
      </Button>
    </form>
  );
}

/** Who this space runs through. */
export function PeoplePanel({ space, people }: { space: Space; people: readonly Person[] }) {
  const [adding, setAdding] = useState(false);
  const sorted = people.toSorted((a, b) => a.fields.name.localeCompare(b.fields.name));
  return (
    <Panel
      title="People"
      count={people.length}
      actions={
        <AddToggle
          open={adding}
          label="Add"
          onToggle={() => {
            setAdding(!adding);
          }}
        />
      }
    >
      {adding ? <AddPerson space={space} /> : null}
      {sorted.length > 0 ? (
        <ul aria-label="People" className="flex flex-col">
          {sorted.map((person) => (
            <PersonRow key={person.id} person={person} />
          ))}
        </ul>
      ) : (
        <PanelEmpty>No one yet.</PanelEmpty>
      )}
    </Panel>
  );
}

function LinkRow({ link }: { link: Curiosity }) {
  const commit = useCommit();
  const { title, url } = link.fields;
  const href = safeHref(url);
  const domain = domainOf(url);
  return (
    <li className="arrive flex items-center gap-3 border-t border-line py-2.5 ps-4 pe-2.5 first:border-t-0">
      <LinkSimpleIcon size={15} aria-hidden="true" className="shrink-0 text-ink-3" />
      <div className="min-w-0 flex-1">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="block truncate text-body-sm font-medium text-ink underline decoration-transparent underline-offset-3 transition-[text-decoration-color] duration-hover ease-out hover-fine:decoration-line-2-more"
          >
            {title}
          </a>
        ) : (
          <p className="truncate text-body-sm font-medium text-ink">{title}</p>
        )}
        <p className="truncate text-caption text-ink-3">{domain ?? "No link"}</p>
      </div>
      {href ? (
        <IconButton
          label={`Copy link to ${title}`}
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
      <IconButton
        label={`Archive ${title}`}
        icon={<ArchiveIcon />}
        onClick={() => {
          void commit(`Archived ${title}`, archive(link));
        }}
      />
    </li>
  );
}

function AddLink({ space }: { space: Space }) {
  const commit = useCommit();
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const typed = url.trim();
  const href = typed ? safeHref(/^[a-z]+:/i.test(typed) ? typed : `https://${typed}`) : null;
  const bad = typed !== "" && href === null;
  return (
    <form
      aria-label="Add a link"
      className="arrive flex flex-col gap-2 border-b border-line bg-sunken px-3.5 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        const called = title.trim() || domainOf(href) || "";
        if (!called || bad) return;
        setTitle("");
        setUrl("");
        void commit(`Saved ${called}`, create("curiosity", space.id, { title: called, url: href }));
      }}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 @max-room-narrow/horizon:grid-cols-1">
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
          label="Title"
          placeholder="Title (optional)"
          autoComplete="off"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
        <Button type="submit" variant="secondary" size="sm" disabled={bad || (!title.trim() && !href)}>
          Add
        </Button>
      </div>
      {bad ? <p className="text-caption text-attention-text">Only web links open from here.</p> : null}
    </form>
  );
}

/** Links and curiosities worth keeping beside the work. */
export function LinksPanel({ space, links }: { space: Space; links: readonly Curiosity[] }) {
  const [adding, setAdding] = useState(false);
  const sorted = links.toSorted(newestFirst);
  return (
    <Panel
      title="Links"
      count={links.length}
      actions={
        <AddToggle
          open={adding}
          label="Add"
          onToggle={() => {
            setAdding(!adding);
          }}
        />
      }
    >
      {adding ? <AddLink space={space} /> : null}
      {sorted.length > 0 ? (
        <ul aria-label="Links" className="flex flex-col">
          {sorted.map((link) => (
            <LinkRow key={link.id} link={link} />
          ))}
        </ul>
      ) : (
        <PanelEmpty>No links yet.</PanelEmpty>
      )}
    </Panel>
  );
}
