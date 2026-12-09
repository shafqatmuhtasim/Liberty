import { Button, Field, IconButton, Monogram, Textarea, toast } from "@liberty/ds";
import { archive, create } from "@liberty/domain";
import { ArchiveIcon, ArrowSquareOutIcon, CopyIcon, LinkSimpleIcon, UserPlusIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { Tag } from "../shell/parts";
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

function PersonRow({ person }: { person: Person }) {
  const commit = useCommit();
  const { name, role } = person.fields;
  return (
    <li className="arrive flex items-start gap-3.5 border-t border-line py-3.5 ps-4.5 pe-2.5 first:border-t-0">
      <Monogram size="md">{initials(name)}</Monogram>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-body font-medium text-ink">{name}</span>
          {role ? <Tag>{role}</Tag> : null}
        </p>
        {person.body ? <p className="mt-1 text-body-sm text-pretty whitespace-pre-line text-ink-2">{person.body}</p> : null}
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
  const [notes, setNotes] = useState("");
  return (
    <form
      aria-label="Add a person"
      className="mt-auto flex flex-col gap-2.5 border-t border-line bg-sunken p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const who = name.trim();
        if (!who) return;
        setName("");
        setRole("");
        setNotes("");
        void commit(`Added ${who}`, create("person", space.id, { name: who, role: role.trim() || null }, notes.trim()));
      }}
    >
      <div className="grid grid-cols-2 gap-2.5 @max-room-narrow/horizon:grid-cols-1">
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
          placeholder="Role, such as Design partner"
          autoComplete="off"
          value={role}
          onChange={(event) => {
            setRole(event.target.value);
          }}
        />
      </div>
      <Textarea
        label="Notes"
        hideLabel
        rows={2}
        autoGrow
        placeholder="How they like to work, what they care about, when you last spoke"
        value={notes}
        onChange={(event) => {
          setNotes(event.target.value);
        }}
      />
      <Button type="submit" variant="secondary" size="sm" icon={<UserPlusIcon />} disabled={!name.trim()} className="self-start">
        Add person
      </Button>
    </form>
  );
}

function LinkRow({ link }: { link: Curiosity }) {
  const commit = useCommit();
  const { title, url } = link.fields;
  const href = safeHref(url);
  const domain = domainOf(url);
  return (
    <li className="arrive flex items-center gap-3 border-t border-line py-3 ps-4.5 pe-2.5 first:border-t-0">
      <span aria-hidden="true" className="inline-grid size-8 shrink-0 place-items-center rounded-xs bg-sunken text-ink-3 shadow-hairline">
        <LinkSimpleIcon size={15} />
      </span>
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
        <p className="mt-1 flex items-center gap-2">{domain ? <Tag>{domain}</Tag> : <span className="text-caption text-ink-3">A curiosity, no link</span>}</p>
      </div>
      {href ? (
        <>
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
          <IconButton
            label={`Open ${title}`}
            icon={<ArrowSquareOutIcon />}
            onClick={() => {
              window.open(href, "_blank", "noopener,noreferrer");
            }}
          />
        </>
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
      className="mt-auto flex flex-col gap-2.5 border-t border-line bg-sunken p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const called = title.trim() || domainOf(href) || "";
        if (!called || bad) return;
        setTitle("");
        setUrl("");
        void commit(`Saved ${called}`, create("curiosity", space.id, { title: called, url: href }));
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
      <Field
        label="Title"
        placeholder="What it is, in your words"
        autoComplete="off"
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
        className="w-full"
      />
      <div className="flex items-center gap-3">
        <Button type="submit" variant="secondary" size="sm" icon={<LinkSimpleIcon />} disabled={bad || (!title.trim() && !href)}>
          Add link
        </Button>
        {bad ? <p className="text-caption text-attention-text">Only web links open from here.</p> : null}
      </div>
    </form>
  );
}

/** Who this space runs through, and the links and curiosities worth keeping beside it. */
export function PeopleTab({ space, people, links }: { space: Space; people: readonly Person[]; links: readonly Curiosity[] }) {
  const sortedPeople = people.toSorted((a, b) => a.fields.name.localeCompare(b.fields.name));
  const sortedLinks = links.toSorted(newestFirst);
  return (
    <div className="grid grid-cols-2 items-start gap-6 @max-split/horizon:grid-cols-1">
      <Panel title="People & stakeholders" icon={<UsersThreeIcon size={16} />} count={people.length} note="The people this space runs through, and how to work with them">
        {sortedPeople.length > 0 ? (
          <ul aria-label="People" className="flex flex-col">
            {sortedPeople.map((person) => (
              <PersonRow key={person.id} person={person} />
            ))}
          </ul>
        ) : (
          <PanelEmpty>No one here yet. Add the partners, testers and stakeholders {space.fields.name} depends on.</PanelEmpty>
        )}
        <AddPerson space={space} />
      </Panel>
      <Panel title="Links & curiosities" icon={<LinkSimpleIcon size={16} />} count={links.length} note="References and rabbit holes, parked until they earn a task">
        {sortedLinks.length > 0 ? (
          <ul aria-label="Links" className="flex flex-col">
            {sortedLinks.map((link) => (
              <LinkRow key={link.id} link={link} />
            ))}
          </ul>
        ) : (
          <PanelEmpty>Nothing parked. Save the docs, repos and articles you keep coming back to.</PanelEmpty>
        )}
        <AddLink space={space} />
      </Panel>
    </div>
  );
}
