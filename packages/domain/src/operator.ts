export const SEARCH_PROVIDERS = ['searxng', 'tavily', 'serper', 'brave', 'openstreetmap'] as const;
export type SearchProviderId = typeof SEARCH_PROVIDERS[number];
export interface SearchSettings {
  readonly searxngUrl: string;
  readonly tavilyApiKey: string;
  readonly serperApiKey: string;
  readonly braveApiKey: string;
  readonly overpassUrl: string;
}
export interface SearchTestResult {
  readonly provider: SearchProviderId;
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly hitCount: number;
  readonly message: string;
}

export interface ProspectingTerms {
  readonly enabled: boolean;
  readonly minActiveLeads: number;
  readonly query: string;
  readonly maxProspects: number;
  readonly cooldownHours: number;
}
export interface ProspectingState {
  readonly id: string;
  readonly prospectingPaused: boolean;
  readonly lastProspectJobAt: string | null;
}
export function isProspectingTerms(raw: unknown): raw is ProspectingTerms {
  if (!raw || typeof raw !== 'object') return false;
  const value = raw as Record<string, unknown>;
  const within = (field: unknown, min: number, max: number) => typeof field === 'number' && Number.isInteger(field) && field >= min && field <= max;
  return typeof value.enabled === 'boolean' && typeof value.query === 'string' && !!value.query.trim() && value.query.length <= 500
    && within(value.minActiveLeads, 1, 50) && within(value.maxProspects, 1, 15) && within(value.cooldownHours, 12, 168);
}

export interface OperatorJobOptions {
  readonly artifactId?: string;
  readonly expectedRevision?: number;
  readonly inputFile?: { readonly artifactId: string; readonly fileId: string };
}
export interface ScriptJob extends OperatorJobOptions { readonly kind: 'script'; readonly text: string }

export interface ArtifactConflict {
  readonly code: 'conflict';
  readonly currentRevision: number;
  readonly currentUpdatedAt: string;
  readonly currentBody: string;
}
export interface ArtifactEdit { readonly title: string; readonly body: string; readonly expectedRevision: number }
export type ArtifactDownload = 'csv' | 'xlsx' | 'md' | 'txt' | 'html' | 'svg' | 'json';
