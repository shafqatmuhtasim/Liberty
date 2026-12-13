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
