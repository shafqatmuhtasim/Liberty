import { Button, Segmented } from "@liberty/ds";
import { EyeSlashIcon } from "@phosphor-icons/react";
import { Breaker } from "./breaker";
import { BLOCKED, PRESETS } from "./data";
import { Panel } from "./fact-list";
import { useToday } from "./today-context";
import type { Preset } from "./types";

/** The breaker, what goes dark, and a promise that getting out early is slow on purpose. */
export function LockdownRoom() {
  const { state, api, dispatch } = useToday();
  const locked = state.lock !== null;
  return (
    <div className="grid grid-cols-1 items-stretch gap-2.5 @3xl/horizon:grid-cols-2">
      <Panel title="Breaker">
        <div className="flex flex-wrap items-center gap-6 p-2">
          <Breaker
            locked={locked}
            onEngage={api.engage}
            onShow={() => {
              dispatch({ type: "lock-show", show: true });
            }}
          />
          <div className="flex min-w-47.5 flex-1 flex-col items-start gap-3">
            <p className="text-heading font-bold">{locked ? "You’re locked in." : "Pull it down when you mean it."}</p>
            <p className="text-label text-ink-3">Unlocking early is slow and a little humiliating, on purpose.</p>
            {locked ? (
              <Button
                variant="primary"
                onClick={() => {
                  dispatch({ type: "lock-show", show: true });
                }}
              >
                Open the control room
              </Button>
            ) : (
              <Segmented
                label="How long"
                value={state.preset}
                options={PRESETS.map((preset) => ({ value: preset.value, label: preset.label }))}
                onValueChange={(value) => {
                  dispatch({ type: "preset", value: value as Preset });
                }}
              />
            )}
          </div>
        </div>
      </Panel>
      <Panel title="Goes dark">
        <ul>
          {BLOCKED.map((site) => (
            <li key={site} className="flex items-center gap-2.5 py-1.75 text-body-sm">
              <EyeSlashIcon size={15} aria-hidden="true" className="text-ink-3" />
              {site}
            </li>
          ))}
        </ul>
        <p className="mt-2.5 text-label text-ink-3">Your plugin test server stays allowed.</p>
      </Panel>
    </div>
  );
}
