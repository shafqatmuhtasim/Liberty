import { Check, cn } from "@liberty/ds";
import { RELEASE } from "./room-data";
import { useToday } from "./today-context";

/** The checklist for shipping VaultShop 2.4. It shows in the Minecraft room and in the chat. */
export function ReleaseList() {
  const { state, dispatch } = useToday();
  return (
    <ul aria-label="Release checklist">
      {RELEASE.map(([id, label]) => {
        const done = state.checks.includes(id);
        return (
          <li key={id} className="flex items-center gap-3.25 py-2 text-body-sm">
            <Check
              label={label}
              checked={done}
              onCheckedChange={() => {
                dispatch({ type: "tick", id });
              }}
            />
            <span className={cn(done && "text-ink-3 line-through")}>{label}</span>
          </li>
        );
      })}
    </ul>
  );
}
