import { cn } from "@liberty/ds";
import { EDGES, SKILLS } from "./room-data";
import { useToday } from "./today-context";

const RADIUS = 27;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SEGMENTS = 5;
const GAP = 5;
/** The area that picks a skill: the ring and its name under it. */
const HIT_WIDTH = 110;
const HIT_HEIGHT = 2 * RADIUS + 26;

/** What you know, as a map: five segments round each skill for its level. Pick one to be asked about it. */
export function SkillGraph() {
  const { state, dispatch } = useToday();
  const at = Object.fromEntries(SKILLS.map((skill) => [skill.id, skill]));
  return (
    <svg viewBox="0 0 500 350" role="group" aria-label="Skill map" className="block h-auto w-full">
      {EDGES.map(([a, b]) => (
        <line key={`${a}-${b}`} x1={at[a]?.x} y1={at[a]?.y} x2={at[b]?.x} y2={at[b]?.y} strokeWidth={1.5} className="stroke-line-2" />
      ))}
      {SKILLS.map((skill) => {
        const chosen = state.skill === skill.id;
        const choose = () => {
          dispatch({ type: "skill", id: skill.id });
        };
        return (
          <g
            key={skill.id}
            role="button"
            tabIndex={0}
            aria-pressed={chosen}
            aria-label={`${skill.label}, mastery ${skill.level} of 5`}
            onClick={choose}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              choose();
            }}
            className="group/node cursor-pointer outline-none"
          >
            <rect x={skill.x - HIT_WIDTH / 2} y={skill.y - RADIUS} width={HIT_WIDTH} height={HIT_HEIGHT} className="fill-transparent" />
            <circle
              cx={skill.x}
              cy={skill.y}
              r={RADIUS}
              strokeWidth={2}
              className={cn(chosen ? "fill-accent-soft" : "fill-raised", "stroke-transparent group-focus-visible/node:stroke-accent")}
            />
            {Array.from({ length: SEGMENTS }, (_, i) => (
              <circle
                key={i}
                cx={skill.x}
                cy={skill.y}
                r={RADIUS}
                fill="none"
                strokeWidth={4.5}
                strokeLinecap="round"
                strokeDasharray={`${CIRCUMFERENCE / SEGMENTS - GAP} ${CIRCUMFERENCE - CIRCUMFERENCE / SEGMENTS + GAP}`}
                strokeDashoffset={-(CIRCUMFERENCE / SEGMENTS) * i}
                transform={`rotate(-90 ${skill.x} ${skill.y})`}
                className={i < skill.level ? (chosen ? "stroke-accent" : "stroke-ink") : "stroke-track"}
              />
            ))}
          </g>
        );
      })}
      {/* The numbers and names are drawn apart from the buttons, so each button's name is its label alone. */}
      <g aria-hidden="true" className="pointer-events-none">
        {SKILLS.map((skill) => (
          <g key={skill.id}>
            <text x={skill.x} y={skill.y + 5} textAnchor="middle" className="fill-ink text-body-lg font-medium">
              {skill.level}
            </text>
            <text x={skill.x} y={skill.y + 47} textAnchor="middle" className="fill-ink-2 text-label font-medium">
              {skill.label}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
