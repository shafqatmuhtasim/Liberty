import { Monogram, Segmented } from "@liberty/ds";
import { FILTERS } from "./data";
import { RoomIcon } from "./icons";
import { SignalCard } from "./signal-card";
import { useToday } from "./today-context";
import type { Filter } from "./types";

/** Everything that wants you, as read-only copies. Liber only acts on one if you pull it in. */
export function InboxRoom() {
  const { state, dispatch } = useToday();
  const list = state.signals.filter((signal) => state.filter === "all" || (state.filter === "urgent" ? signal.urgent : signal.src === state.filter));
  return (
    <div className="flex max-w-2xl flex-col gap-3.5">
      <Segmented
        label="Filter signals"
        value={state.filter}
        options={FILTERS.map((filter) => ({ value: filter.value, label: filter.label }))}
        onValueChange={(value) => {
          dispatch({ type: "filter", value: value as Filter });
        }}
        className="self-start"
      />
      <div className="flex flex-col gap-2">
        {list.length > 0 ? (
          list.map((signal) => <SignalCard key={signal.id} signal={signal} level={2} />)
        ) : (
          <div className="arrive flex flex-col items-center gap-2 px-4 py-12 text-center">
            <Monogram size="md">
              <RoomIcon room="inbox" />
            </Monogram>
            <p>Nothing needs you here.</p>
            <p className="text-label text-ink-3">Go build something.</p>
          </div>
        )}
      </div>
      <p className="text-label text-ink-3">Cards are read-only copies. Links inside them never open, and Liber only acts on one if you pull it in.</p>
    </div>
  );
}
