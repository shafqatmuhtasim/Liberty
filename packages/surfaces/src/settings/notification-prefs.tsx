import { browserDevice } from "@liberty/client";
import { Button, Field, Select, Switch, toast } from "@liberty/ds";
import { useCallback, useEffect, useState } from "react";
import { SettingRow } from "./parts";

/** What the server keeps about when it may interrupt you. It applies to every device. */
interface Prefs {
  readonly quietHours: { readonly from: string; readonly to: string; readonly tz: string } | null;
  readonly quietAppliesToReminders: boolean;
  readonly globalNotificationsPerDay: number;
}

const ENDPOINT = "/api/v1/notification-prefs";
const CAPS: readonly number[] = [0, 3, 6, 12, 24, 50, 100];
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

async function prefsRequest(next?: Prefs): Promise<Prefs> {
  const res = await fetch(ENDPOINT, {
    method: next ? "PUT" : "GET",
    headers: { "x-liberty-device": browserDevice(), accept: "application/json", ...(next ? { "content-type": "application/json" } : {}) },
    ...(next ? { body: JSON.stringify(next) } : {}),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Request failed (${String(res.status)})`);
  return ((await res.json()) as { prefs: Prefs }).prefs;
}

/** The saved preferences and a way to change them. A change shows at once and is read back if the server refuses it. */
function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    prefsRequest()
      .then(setPrefs)
      .catch(() => {
        setFailed(true);
      });
  }, []);
  useEffect(load, [load]);

  const save = (next: Prefs) => {
    setPrefs(next);
    prefsRequest(next).catch(() => {
      toast("Couldn’t save. Try again.");
      load();
    });
  };

  return { prefs, failed, load, save };
}

/** One end of quiet hours, saved once you leave the field. */
function QuietTime({ label, value, onSave }: { label: string; value: string; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <Field
      type="time"
      label={label}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={() => {
        if (CLOCK.test(draft) && draft !== value) onSave(draft);
      }}
      className="w-32"
    />
  );
}

/** Quiet hours and the daily cap, as rows of the Notifications group. */
export function NotificationPrefsRows() {
  const { prefs, failed, load, save } = usePrefs();

  if (!prefs) {
    return failed ? (
      <SettingRow
        title="Quiet hours and daily limit"
        description="Couldn’t load these from the server."
        control={
          <Button variant="secondary" size="sm" onClick={load}>
            Try again
          </Button>
        }
      />
    ) : null;
  }

  const quiet = prefs.quietHours;
  const cap = prefs.globalNotificationsPerDay;
  const caps = CAPS.includes(cap) ? CAPS : [...CAPS, cap].toSorted((a, b) => a - b);
  const setHours = (from: string, to: string) => {
    save({ ...prefs, quietHours: { from, to, tz: localZone() } });
  };

  return (
    <>
      <SettingRow
        title="Quiet hours"
        description="Hold alerts overnight or while you focus."
        control={
          <Switch
            label="Quiet hours"
            checked={quiet !== null}
            onCheckedChange={(on) => {
              save({ ...prefs, quietHours: on ? { from: "22:00", to: "07:00", tz: localZone() } : null });
            }}
          />
        }
      >
        {quiet ? (
          <div className="flex flex-wrap items-center gap-2 text-label text-ink-3">
            <QuietTime key={`from-${quiet.from}`} label="Quiet from" value={quiet.from} onSave={(from) => setHours(from, quiet.to)} />
            <span>to</span>
            <QuietTime key={`to-${quiet.to}`} label="Quiet until" value={quiet.to} onSave={(to) => setHours(quiet.from, to)} />
          </div>
        ) : null}
      </SettingRow>
      {quiet ? (
        <SettingRow
          title="Reminders wait too"
          description="Otherwise a reminder arrives at the time you picked."
          control={
            <Switch
              label="Reminders wait for quiet hours"
              checked={prefs.quietAppliesToReminders}
              onCheckedChange={(on) => {
                save({ ...prefs, quietAppliesToReminders: on });
              }}
            />
          }
        />
      ) : null}
      <SettingRow
        title="Alerts a day"
        description="The most Liberty sends in one day, across everything."
        control={
          <Select
            label="Alerts a day"
            size="sm"
            value={String(cap)}
            options={caps.map((each) => ({ value: String(each), label: each === 0 ? "None" : String(each) }))}
            onValueChange={(value) => {
              save({ ...prefs, globalNotificationsPerDay: Number(value) });
            }}
            className="w-28"
          />
        }
      />
    </>
  );
}
