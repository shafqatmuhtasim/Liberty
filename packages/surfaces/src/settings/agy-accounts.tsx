import { Button, ExternalIcon, Field, IconButton, PlusIcon, RefreshIcon, Switch, Tooltip, TrashIcon, cn, toast } from "@liberty/ds";
import { GoogleLogo } from "../shell/brand-logos";
import { useCallback, useEffect, useState } from "react";
import { Tag } from "../shell/parts";
import { agyModelsOf, cancelAgyLogin, fetchAgyUsage, finishAgyLogin, removeAgyAccount, requestError, startAgyLogin, switchAgyAccount } from "../shell/settings-api";
import type { AgyAccount, AgyBackgroundStatus, AgyLoginStart, AgyQuotaGroup, PublicLibertySettings, SettingsUpdatePatch } from "../shell/settings-api";
import { SettingRow, SettingsGroup } from "./parts";

type Usage = Readonly<Record<string, readonly AgyQuotaGroup[] | null>>;

/** "Gemini Models" reads as "Gemini", "Claude and GPT models" as "Claude". */
const groupWord = (name: string) => name.split(/\s+/)[0] ?? name;

const percent = (fraction: number) => `${String(Math.round(fraction * 100))}%`;

function resetsIn(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const hours = Math.round(ms / 3_600_000);
  if (hours < 1) return "resets within the hour";
  if (hours < 36) return `resets in ${String(hours)}h`;
  return `resets in ${String(Math.round(hours / 24))} days`;
}

/** Each group's tightest limit: "Gemini 4% left, resets in 2 days · Claude 100%". */
function quotaLine(groups: readonly AgyQuotaGroup[] | null | undefined): string | null {
  if (!groups || groups.length === 0) return null;
  return groups
    .flatMap((group) => {
      const tightest = [...group.buckets].sort((a, b) => a.remaining - b.remaining)[0];
      if (!tightest) return [];
      const low = tightest.remaining < 0.2;
      const reset = low ? resetsIn(tightest.resetsAt) : null;
      return [`${groupWord(group.name)} ${percent(tightest.remaining)}${low ? " left" : ""}${reset ? `, ${reset}` : ""}`];
    })
    .join(" · ");
}

function AccountRow({ account, active, usage, loadingUsage, onChanged }: { account: AgyAccount; active: boolean; usage: readonly AgyQuotaGroup[] | null | undefined; loadingUsage: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const name = account.email ?? account.geminiDir;
  const quota = quotaLine(usage);
  const run = (work: () => Promise<void>, done: string) => {
    setBusy(true);
    work()
      .then(() => {
        toast(done);
        onChanged();
      })
      .catch((error: unknown) => {
        toast(requestError(error));
      })
      .finally(() => {
        setBusy(false);
        setConfirming(false);
      });
  };
  return (
    <div className="flex min-h-16 items-center gap-3.5 px-5 py-3">
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-xs bg-raised text-ink-2 border border-line">
        <GoogleLogo size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm text-ink" translate="no">
          {name}
        </p>
        <p className="text-caption text-pretty text-ink-3 tabular-nums">
          {!account.signedIn ? "Not signed in" : quota ?? (loadingUsage ? "Checking quota…" : account.email ? "Quota unknown" : account.geminiDir)}
        </p>
      </div>
      {active ? (
        <Tag tone="accent">In use</Tag>
      ) : confirming ? (
        <>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
            Keep
          </Button>
          <Button variant="danger" size="sm" loading={busy} onClick={() => run(() => removeAgyAccount(account.geminiDir), "Signed out.")}>
            Sign out
          </Button>
        </>
      ) : (
        <>
          <Button variant="secondary" size="sm" loading={busy} disabled={!account.signedIn} onClick={() => run(() => switchAgyAccount(account.geminiDir), `Switched to ${name}.`)}>
            Use
          </Button>
          <Tooltip label="Sign out of this account">
            <IconButton label={`Sign out ${name}`} icon={<TrashIcon />} onClick={() => setConfirming(true)} />
          </Tooltip>
        </>
      )}
    </div>
  );
}

/** Adding an account: the server starts agy's Google sign-in, you open the link, and paste back the code. */
function AddAccount({ onAdded }: { onAdded: () => void }) {
  const [login, setLogin] = useState<AgyLoginStart | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!login) return;
    const id = login.id;
    return () => {
      void cancelAgyLogin(id).catch(() => undefined);
    };
  }, [login]);

  const start = () => {
    setBusy(true);
    startAgyLogin()
      .then((started) => {
        setLogin(started);
        setCode("");
      })
      .catch((error: unknown) => {
        toast(requestError(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const finish = () => {
    if (!login) return;
    setBusy(true);
    finishAgyLogin(login.id, code)
      .then((account) => {
        toast(`Signed in as ${account.email ?? account.geminiDir}.`);
        // The server already closed this sign-in, so leave it without cancelling.
        setLogin(null);
        onAdded();
      })
      .catch((error: unknown) => {
        toast(requestError(error));
        setLogin(null);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  if (!login) {
    return (
      <div className="px-5 py-3.5">
        <Button variant="secondary" size="sm" icon={<PlusIcon />} loading={busy} onClick={start}>
          Add Google account
        </Button>
      </div>
    );
  }

  return (
    <div className="arrive flex flex-col gap-3.5 bg-wash px-5 py-4">
      <div className="flex flex-col gap-1.5">
        <p className="text-body-sm text-ink">1. Sign in with Google</p>
        <p className="text-label text-pretty text-ink-3">Sign in with the account you want to add, then copy the code Google shows.</p>
        <div>
          <Button variant="secondary" size="sm" icon={<ExternalIcon />} onClick={() => window.open(login.url, "_blank", "noopener")}>
            Open Google sign-in
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`agy-code-${login.id}`} className="text-body-sm text-ink">
          2. Paste the code
        </label>
        <div className="flex items-center gap-2 @max-room-narrow/horizon:flex-col @max-room-narrow/horizon:items-stretch">
          <Field
            id={`agy-code-${login.id}`}
            label="Code from Google"
            spellCheck={false}
            autoComplete="off"
            placeholder="4/0A… or full redirect URL"
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && code.trim()) finish();
            }}
            className="min-w-0 flex-1 @max-room-narrow/horizon:flex-none"
          />
          <Button variant="primary" size="sm" loading={busy} disabled={!code.trim()} onClick={finish}>
            Finish
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setLogin(null)}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}

/** What background work would do right now: the model it uses, or why it is paused and what to do about it. */
function BackgroundStatus({ status }: { status: AgyBackgroundStatus | undefined }) {
  if (!status) return null;
  if (status.why === "off") return null;
  if (status.ready) {
    const left = status.remaining === null ? "" : `, ${percent(status.remaining)} left`;
    return <span className="mt-1 block text-ink-2">{`Uses Antigravity · ${status.label}${left}.`}</span>;
  }
  return <span className="mt-1 block text-attention-text">{status.message}</span>;
}

/**
 * The Google accounts agy answers with on the server: which one is in use, how much quota each has left, and
 * whether Liber moves to the next one by itself when the one in use runs out.
 */
export function AgyAccountsGroup({ settings, update }: { settings: PublicLibertySettings; update: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings> }) {
  const accounts = settings.environment.agyAccounts ?? [];
  const active = settings.ai.agyAcp.geminiDir;
  const autoSwitch = settings.ai.agyAcp.autoSwitch ?? true;
  const signedIn = accounts.filter((account) => account.signedIn).length;
  const backgroundOn = settings.ai.agyAcp.background ?? true;
  const backgroundModel = settings.ai.agyAcp.backgroundModel ?? "";
  const listed = agyModelsOf(settings);
  // A saved choice the profile no longer lists stays visible, so it can be seen and cleared.
  const backgroundChoices = backgroundModel && !listed.some((each) => each.id === backgroundModel) ? [...listed, { id: backgroundModel, name: backgroundModel }] : listed;
  const [usage, setUsage] = useState<Usage>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback((fresh: boolean) => {
    setLoading(true);
    fetchAgyUsage(fresh)
      .then(setUsage)
      .catch(() => {
        setUsage({});
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  const accountKey = accounts.map((account) => account.geminiDir).join("|");
  useEffect(() => {
    load(false);
  }, [load, accountKey]);

  return (
    <SettingsGroup
      title="Google accounts"
      aside={
        <span className="flex items-center gap-1">
          {`${String(signedIn)} signed in`}
          <Tooltip label="Refresh quota">
            <IconButton label="Refresh quota" icon={<span className={cn("inline-grid", loading && "animate-spin")}><RefreshIcon size={14} /></span>} className="size-7" onClick={() => load(true)} />
          </Tooltip>
        </span>
      }
    >
      {accounts.map((account) => (
        <AccountRow
          key={account.geminiDir}
          account={account}
          active={account.geminiDir === active}
          usage={usage[account.geminiDir]}
          loadingUsage={loading}
          onChanged={() => load(true)}
        />
      ))}
      <AddAccount onAdded={() => load(true)} />
      <SettingRow
        title="Background reasoning"
        description={
          <>
            Use Antigravity for background research when quota allows. Scheduled checks and reminders work independently.
            <BackgroundStatus status={settings.environment.agyBackground} />
          </>
        }
        control={
          <Switch
            label="Background reasoning"
            checked={backgroundOn}
            onCheckedChange={(background) => {
              void update({ ai: { agyAcp: { background } } }).catch(() => toast("Couldn’t save. Try again."));
            }}
          />
        }
      />
      <SettingRow
        title="Background model"
        description="Background work can use a smaller model to leave more quota for chat and coding. Only models this account offers are listed."
        control={
          <select
            aria-label="Background model"
            className="rounded-md border border-line bg-raised px-3 py-2 text-label text-ink disabled:opacity-60"
            disabled={!backgroundOn}
            value={backgroundModel}
            onChange={(event) => {
              void update({ ai: { agyAcp: { backgroundModel: event.target.value } } }).catch(() => toast("Couldn’t save. Try again."));
            }}
          >
            <option value="">Same as chat</option>
            {backgroundChoices.map((each) => <option key={each.id} value={each.id}>{each.name}</option>)}
          </select>
        }
      >
        {backgroundOn && settings.environment.agyBackground?.note ? (
          <p className="text-label text-pretty text-attention-text">{settings.environment.agyBackground.note}</p>
        ) : null}
      </SettingRow>
      <SettingRow
        title="Keep quota for chat and coding"
        description="Pause optional model work at this level or when quota is unknown."
        control={
          <select
            aria-label="Quota reserve"
            className="rounded-md border border-line bg-raised px-3 py-2 text-label text-ink"
            value={settings.ai.agyAcp.reservePercent ?? 25}
            onChange={(event) => {
              const reservePercent = Number(event.target.value);
              void update({ ai: { agyAcp: { reservePercent } } }).catch(() => toast("Couldn’t save. Try again."));
            }}
          >
            {[0, 10, 25, 50, 75, 100].map((value) => <option key={value} value={value}>{value}%</option>)}
          </select>
        }
      />
      <SettingRow
        title="Auto-switch on quota limit"
        description={signedIn > 1 ? "Automatically switch to the next account when quota runs out." : "Add another account to switch automatically when quota runs out."}
        control={
          <Switch
            label="Auto-switch on quota limit"
            checked={autoSwitch}
            onCheckedChange={(on) => {
              update({ ai: { agyAcp: { autoSwitch: on } } }).catch(() => {
                toast("Couldn’t save. Try again.");
              });
            }}
          />
        }
      />
    </SettingsGroup>
  );
}
