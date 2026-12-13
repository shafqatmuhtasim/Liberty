import { Button, Dot, Field, cn, toast } from "@liberty/ds";
import { useId, useState } from "react";
import { requestError, testSearchProvider } from "../shell/settings-api";
import type { PublicLibertySettings, SearchProviderId, SearchSettings, SearchTestResult, SettingsUpdatePatch } from "../shell/settings-api";
import { WorkbenchSection } from "../shell/workbench";

interface ProviderSpec {
  readonly provider: SearchProviderId;
  readonly field: keyof SearchSettings;
  readonly label: string;
  readonly kind: "url" | "secret";
  readonly role: string;
  readonly placeholder: string;
  readonly emptyNote: string;
}

const PROVIDERS: readonly ProviderSpec[] = [
  {
    provider: "searxng",
    field: "searxngUrl",
    label: "SearXNG",
    kind: "url",
    role: "1 · Self-hosted meta-search",
    placeholder: "http://localhost:8080",
    emptyNote: "Not configured",
  },
  {
    provider: "tavily",
    field: "tavilyApiKey",
    label: "Tavily",
    kind: "secret",
    role: "2 · AI-focused web search",
    placeholder: "tvly-…",
    emptyNote: "Not configured",
  },
  {
    provider: "serper",
    field: "serperApiKey",
    label: "Serper",
    kind: "secret",
    role: "3 · Google SERP API",
    placeholder: "API key",
    emptyNote: "Not configured",
  },
  {
    provider: "brave",
    field: "braveApiKey",
    label: "Brave Search",
    kind: "secret",
    role: "4 · Independent web index",
    placeholder: "BSA…",
    emptyNote: "Not configured",
  },
  {
    provider: "openstreetmap",
    field: "overpassUrl",
    label: "OpenStreetMap (Overpass)",
    kind: "url",
    role: "Local places · Optional custom Overpass endpoint",
    placeholder: "https://overpass-api.de/api/interpreter",
    emptyNote: "Default Overpass",
  },
] as const;

const FAILURE_COPY: Readonly<Record<string, string>> = {
  unavailable: "Unavailable — check your URL or API key.",
  capacity: "Rate-limited or timed out.",
  unsupported: "Query not supported by this provider.",
};

function validateEndpoint(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "Use an http:// or https:// URL.";
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return "Remove query strings, hashes, or embedded credentials.";
    return null;
  } catch {
    return "Enter a valid http:// or https:// URL.";
  }
}

export interface SearchSettingsSectionProps {
  readonly settings: PublicLibertySettings | null;
  readonly saving: boolean;
  readonly update: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings>;
  readonly testProvider?: (provider: SearchProviderId) => Promise<SearchTestResult>;
}

function SearchProviderRow({
  spec,
  savedValue,
  locked,
  saving,
  update,
  testProvider,
}: {
  readonly spec: ProviderSpec;
  readonly savedValue: string;
  readonly locked: boolean;
  readonly saving: boolean;
  readonly update: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings>;
  readonly testProvider: (provider: SearchProviderId) => Promise<SearchTestResult>;
}) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "clear" | null>(null);
  const [testing, setTesting] = useState(false);
  const [probe, setProbe] = useState<SearchTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isSecret = spec.kind === "secret";
  const saved = savedValue !== "";
  const shown = typed ?? (isSecret ? "" : savedValue);
  const changed = typed !== null && typed.trim() !== (isSecret ? "" : savedValue);
  const canTest = !locked && !saving && busy === null && !changed && (saved || spec.provider === "openstreetmap");

  const statusText = isSecret ? (saved ? `Saved ${savedValue}` : spec.emptyNote) : saved ? "Saved" : spec.emptyNote;

  const commit = async (next: string | null, mode: "save" | "clear") => {
    setBusy(mode);
    setError(null);
    try {
      await update({ search: { [spec.field]: next } });
      setTyped(null);
      setProbe(null);
      toast(mode === "clear" ? `${spec.label} cleared` : `${spec.label} saved`);
    } catch (err: unknown) {
      setError(requestError(err) || "Couldn’t save. Nothing changed.");
    } finally {
      setBusy(null);
    }
  };

  const runProbe = async () => {
    setTesting(true);
    setError(null);
    try {
      setProbe(await testProvider(spec.provider));
    } catch (err: unknown) {
      setProbe({
        provider: spec.provider,
        ok: false,
        hitCount: 0,
        latencyMs: 0,
        message: requestError(err) || "No response from server.",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!changed || locked || saving || busy !== null) return;
    const clean = shown.trim();
    if (spec.kind === "url" && clean !== "") {
      const issue = validateEndpoint(clean);
      if (issue) {
        setError(issue);
        return;
      }
    }
    void commit(clean === "" ? null : clean, clean === "" ? "clear" : "save");
  };

  return (
    <form aria-label={spec.label} className="flex flex-col gap-2 py-4" onSubmit={handleSubmit}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <label htmlFor={id} className="text-body-sm text-ink">
            {spec.label}
          </label>
          <span className="text-caption text-ink-3">{spec.role}</span>
        </div>
        <span className={cn("shrink-0 text-caption tabular-nums", saved ? "text-ink-2" : "text-ink-3")}>{statusText}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Field
          id={id}
          label={spec.label}
          type={isSecret ? "password" : "url"}
          autoComplete="off"
          spellCheck={false}
          disabled={locked || busy !== null}
          placeholder={isSecret && saved ? savedValue : spec.placeholder}
          value={shown}
          onChange={(event) => {
            setTyped(event.target.value);
            if (error) setError(null);
          }}
          className="min-w-48 flex-1"
        />
        {changed ? (
          <>
            <Button type="submit" variant="primary" size="sm" loading={busy === "save"} disabled={locked || saving || busy !== null}>
              Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              onClick={() => {
                setTyped(null);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            {saved ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={busy === "clear"}
                disabled={locked || saving || busy !== null}
                onClick={() => {
                  void commit(null, "clear");
                }}
              >
                Clear
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={testing}
              disabled={!canTest}
              onClick={() => {
                void runProbe();
              }}
            >
              Test
            </Button>
          </>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-caption text-attention-text">
          {error}
        </p>
      ) : null}

      {probe ? (
        <p role="status" className="flex items-center gap-2 text-caption text-ink-2 tabular-nums">
          <Dot variant={probe.ok ? "positive" : "attention"} label={probe.ok ? "Search healthy" : "Search unavailable"} />
          <span>
            {probe.ok
              ? `${probe.message} · ${String(probe.hitCount)} ${probe.hitCount === 1 ? "hit" : "hits"} · ${probe.latencyMs.toLocaleString()} ms`
              : `${FAILURE_COPY[probe.message] ?? probe.message}${probe.latencyMs > 0 ? ` · ${probe.latencyMs.toLocaleString()} ms` : ""}`}
          </span>
        </p>
      ) : null}
    </form>
  );
}

/** Multi-provider web search failover settings and live probe test (SearXNG -> Tavily -> Serper -> Brave, plus Overpass). */
export function SearchSettingsSection({ settings, saving, update, testProvider = testSearchProvider }: SearchSettingsSectionProps) {
  const search = settings?.search;
  return (
    <WorkbenchSection
      title="Web search"
      description="Failover order: SearXNG → Tavily → Serper → Brave. OpenStreetMap powers local business discovery."
    >
      {settings === null ? (
        <p className="text-label text-ink-3">Connect to the server to edit or test web search providers.</p>
      ) : null}
      <div className="divide-y divide-line border-y border-line">
        {PROVIDERS.map((spec) => (
          <SearchProviderRow
            key={spec.provider}
            spec={spec}
            savedValue={search?.[spec.field] ?? ""}
            locked={settings === null}
            saving={saving}
            update={update}
            testProvider={testProvider}
          />
        ))}
      </div>
      <p className="text-caption text-ink-3">
        API keys stay on your server and show masked after saving. Environment variables supply defaults when a field is left blank.
      </p>
    </WorkbenchSection>
  );
}
