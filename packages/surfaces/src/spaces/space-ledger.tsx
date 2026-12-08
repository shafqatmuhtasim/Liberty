import { useItems } from "@liberty/client";
import { Button, Card, Field, IconButton, Monogram } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { archive, create } from "@liberty/domain";
import { ArchiveIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { SectionHead, Tag, Tally } from "../shell/parts";

type Space = Item<"space">;

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || "?";

/** Quick notes that belong to this space: one line each, kept until archived. */
function Notes({ space }: { space: Space }) {
  const commit = useCommit();
  const notes = useItems("note", space.id).toSorted((a, b) => (a.id < b.id ? 1 : -1));
  const [text, setText] = useState("");
  return (
    <section aria-label="Notes">
      <SectionHead title="Notes">
        <Tally>{notes.length}</Tally>
      </SectionHead>
      <Card padding="none" clip>
        {notes.length > 0 ? (
          <ul aria-label="Notes" className="flex flex-col">
            {notes.map((note) => (
              <li key={note.id} className="arrive flex items-start gap-2 border-t border-line py-2.5 ps-4 pe-1.5 first:border-t-0">
                <p className="min-w-0 flex-1 pt-1.5 text-body-sm wrap-break-word text-ink">{note.fields.title}</p>
                <IconButton
                  label={`Archive note: ${note.fields.title}`}
                  icon={<ArchiveIcon />}
                  onClick={() => {
                    void commit("Archived a note", archive(note));
                  }}
                />
              </li>
            ))}
          </ul>
        ) : null}
        <form
          className="flex items-center gap-2 border-t border-line p-3 first:border-t-0"
          onSubmit={(event) => {
            event.preventDefault();
            const title = text.trim();
            if (!title) return;
            setText("");
            void commit("Noted", create("note", space.id, { title }));
          }}
        >
          <Field
            label="New note"
            placeholder="Jot something down"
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
    </section>
  );
}

/** The people this space runs through, each with the part they play. */
function People({ space }: { space: Space }) {
  const commit = useCommit();
  const people = useItems("person", space.id).toSorted((a, b) => a.fields.name.localeCompare(b.fields.name));
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  return (
    <section aria-label="People">
      <SectionHead title="People">
        <Tally>{people.length}</Tally>
      </SectionHead>
      <Card padding="none" clip>
        {people.length > 0 ? (
          <ul aria-label="People" className="flex flex-col">
            {people.map((person) => (
              <li key={person.id} className="arrive flex items-center gap-2.5 border-t border-line py-2 ps-3.5 pe-1.5 first:border-t-0">
                <Monogram size="sm">{initial(person.fields.name)}</Monogram>
                <span className="min-w-0 flex-1 truncate text-body-sm font-medium text-ink">{person.fields.name}</span>
                {person.fields.role ? <Tag>{person.fields.role}</Tag> : null}
                <IconButton
                  label={`Archive ${person.fields.name}`}
                  icon={<ArchiveIcon />}
                  onClick={() => {
                    void commit(`Archived ${person.fields.name}`, archive(person));
                  }}
                />
              </li>
            ))}
          </ul>
        ) : null}
        <form
          className="flex flex-col gap-2 border-t border-line p-3 first:border-t-0"
          onSubmit={(event) => {
            event.preventDefault();
            const who = name.trim();
            if (!who) return;
            setName("");
            setRole("");
            void commit(`Added ${who}`, create("person", space.id, { name: who, role: role.trim() || null }));
          }}
        >
          <div className="flex gap-2">
            <Field
              label="Name"
              placeholder="Name"
              autoComplete="off"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
              className="min-w-0 flex-1"
            />
            <Field
              label="Role"
              placeholder="Role"
              autoComplete="off"
              value={role}
              onChange={(event) => {
                setRole(event.target.value);
              }}
              className="w-24 min-w-0"
            />
          </div>
          <Button type="submit" variant="secondary" size="sm" disabled={!name.trim()} className="self-start">
            Add person
          </Button>
        </form>
      </Card>
    </section>
  );
}

/** The quiet column beside the work: notes and people. */
export function SpaceLedger({ space }: { space: Space }) {
  return (
    <div className="flex flex-col gap-7">
      <Notes space={space} />
      <People space={space} />
    </div>
  );
}
