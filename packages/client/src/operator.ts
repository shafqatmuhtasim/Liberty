import type { ProspectingState, SearchProviderId, SearchSettings, SearchTestResult } from '@liberty/domain';
import { authHeaders, type TransportConfig } from './transport';

export function createOperatorClient(config: TransportConfig) {
  const request = async <Result>(path: string, method = 'GET', body?: unknown): Promise<Result> => {
    const response = await (config.fetchFn ?? fetch)(`${config.origin.replace(/\/+$/, '')}/api/v1/${path}`, {
      method, headers: authHeaders(config, { 'content-type': 'application/json' }), body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Operator request failed (${response.status})`);
    return response.json() as Promise<Result>;
  };
  return {
    pauseProspecting: (id: string) => request<{ responsibility: ProspectingState }>(`responsibilities/${encodeURIComponent(id)}/prospecting/pause`, 'POST', {}),
    resumeProspecting: (id: string) => request<{ responsibility: ProspectingState }>(`responsibilities/${encodeURIComponent(id)}/prospecting/resume`, 'POST', {}),
    async searchSettings(search?: Partial<Record<keyof SearchSettings, string | null>>) {
      return (await request<{ search: SearchSettings }>('settings', search ? 'PUT' : 'GET', search ? { search } : undefined)).search;
    },
    testSearch: (provider: SearchProviderId) => request<SearchTestResult>('research/search/test', 'POST', { provider }),
  };
}
