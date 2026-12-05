import { Button, Card, cn } from "@liberty/ds";
import { Facts, Panel } from "./fact-list";
import { PanelTitle } from "./parts";
import { HABITS, LOOPS } from "./room-data";
import { SleepChart } from "./sleep-chart";
import { useToday } from "./today-context";

const JOURNAL_NOTE = "Voice ramble, last night 00:52";

function Journal() {
  const { state, api } = useToday();
  return (
    <Panel title="Journal">
      {state.journal ? (
        <div>
          <p className="text-lead">“Felt stuck on the startup again. The gym helped more than I wanted to admit.”</p>
          <p className="mt-1.5 text-label text-ink-3">{JOURNAL_NOTE}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {state.confirmForget ? (
              <>
                <span className="arrive text-label text-ink-3">Erase it for good? No copy is kept.</span>
                <Button
                  variant="danger"
                  size="xs"
                  onClick={() => {
                    api.forget("yes");
                  }}
                >
                  Forget it
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    api.forget("no");
                  }}
                >
                  Keep
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => {
                  api.forget("ask");
                }}
              >
                Forget this
              </Button>
            )}
          </div>
        </div>
      ) : (
        <p role="status" className="arrive text-ink-3">
          Removed. Liber no longer knows it.
        </p>
      )}
    </Panel>
  );
}

/** Sleep, habits and the journal. Nothing here nags. */
export function LifeRoom() {
  return (
    <div className="grid grid-cols-1 items-start gap-2.5 @3xl/horizon:grid-cols-2">
      <Card padding="none" className="@3xl/horizon:col-span-2">
        <section className="p-4">
          <PanelTitle>Rhythm, last two weeks</PanelTitle>
          <ul>
            {HABITS.map(([name, bits]) => (
              <li key={name} className="flex flex-wrap items-center justify-between gap-3 py-1.75 text-body-sm">
                <span>{name}</span>
                <span role="img" aria-label={`${[...bits].filter((bit) => bit === "1").length} of 14 days`} className="flex gap-1.25">
                  {[...bits].map((bit, index) => (
                    <i
                      // The pips are a fixed row of fourteen days; their place is their identity.
                      key={`${name}${String(index)}`}
                      className={cn("size-4.5 rounded-2xs", bit === "1" ? "bg-accent" : "bg-sunken-active", index === 13 && "ring-2 ring-accent ring-offset-2 ring-offset-raised")}
                    />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </Card>
      <Panel title="Sleep">
        <SleepChart />
      </Panel>
      <Panel title="Loops you’re breaking">
        <Facts items={LOOPS} />
      </Panel>
      <Journal />
    </div>
  );
}
