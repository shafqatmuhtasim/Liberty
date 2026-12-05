import { Button, Field } from "@liberty/ds";
import { BookOpenIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Panel } from "./fact-list";
import { DRILLS, REVEAL, SKILLS } from "./room-data";
import { SkillGraph } from "./skill-graph";
import { useToday } from "./today-context";

/** A one-line form: a field and its button. */
function InlineForm({ label, placeholder, action, variant, onSubmit }: { label: string; placeholder: string; action: string; variant: "primary" | "secondary"; onSubmit: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        onSubmit(text.trim());
        setText("");
      }}
    >
      <Field
        label={label}
        placeholder={placeholder}
        autoComplete="off"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="flex-1"
      />
      <Button type="submit" variant={variant} size="sm">
        {action}
      </Button>
    </form>
  );
}

function Drill() {
  const { state, dispatch } = useToday();
  const skill = SKILLS.find((each) => each.id === state.skill) ?? SKILLS[0];
  const [question = "", ...follow] = DRILLS[state.skill] ?? [];
  if (!skill) return null;
  const tries = state.attempts.length;
  const asked = tries > 0 ? (follow[Math.min(tries - 1, follow.length - 1)] ?? question) : question;
  const left = 2 - tries;
  return (
    <Panel title={`${skill.label}, mastery ${skill.level} of 5`}>
      <div className="flex min-h-72 flex-col gap-3">
        <p data-liber-line="" className="arrive text-lead font-medium">
          {asked}
        </p>
        {state.attempts.map((attempt, index) => (
          <p key={`${attempt}${String(index)}`} className="arrive rounded-sm bg-sunken px-2.75 py-2.25 text-label text-ink-2">
            <span className="block text-caption text-ink-3">You said</span>
            <span className="block">{attempt}</span>
          </p>
        ))}
        {state.revealed ? <p className="arrive rounded-sm bg-accent-soft px-3 py-2.5 text-body-sm">{REVEAL}</p> : null}
        <div className="mt-auto flex flex-col gap-3">
          <InlineForm
            key={state.skill}
            label="Your answer"
            placeholder="Your answer, rough is fine"
            action="Answer"
            variant="primary"
            onSubmit={(text) => {
              dispatch({ type: "attempt", text });
            }}
          />
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="xs"
              disabled={left > 0}
              onClick={() => {
                dispatch({ type: "reveal" });
              }}
            >
              Reveal
            </Button>
            <span className="text-label text-ink-3">{left > 0 ? `Unlocks after ${String(left)} more ${tries === 1 ? "try" : "tries"}` : "You earned it"}</span>
          </div>
        </div>
      </div>
    </Panel>
  );
}

/** Two active tracks, a map of what you know, and one question at a time. */
export function LearnRoom() {
  const { state, dispatch } = useToday();
  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-1 gap-2.5 @2xl/horizon:grid-cols-2">
        <div className="rounded-xl bg-raised px-4 py-3.5 text-body-sm font-medium shadow-raised">
          <p>Java concurrency for plugins</p>
          <p className="mt-0.5 text-label font-normal text-ink-3">Active slot 1 of 2</p>
        </div>
        <div className="rounded-xl bg-sunken px-4 py-3.5 text-body-sm font-medium">
          <p>Sales calls without freezing</p>
          <p className="mt-0.5 text-label font-normal text-ink-3">Active slot 2 of 2</p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2.5 @4xl/horizon:grid-cols-2">
        <Panel title="Skill map">
          <SkillGraph />
        </Panel>
        <Drill />
      </div>
      <Panel title="Curiosity parking lot">
        <ul className="mb-3">
          {state.parked.map((idea, index) => (
            <li key={`${idea}${String(index)}`} className="arrive flex items-center gap-2.5 py-1.5 text-body-sm text-ink-2">
              <BookOpenIcon size={15} aria-hidden="true" />
              {idea}
            </li>
          ))}
        </ul>
        <InlineForm
          label="Park an idea"
          placeholder="Drop a link or an idea"
          action="Park it"
          variant="secondary"
          onSubmit={(text) => {
            dispatch({ type: "park", text });
          }}
        />
      </Panel>
    </div>
  );
}
