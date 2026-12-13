import type { ScriptJob } from '@liberty/domain';
import { createJobsClient, type JobSubmission } from './jobs';
import type { ArtifactConflict, ArtifactDownload, ArtifactEdit, ProspectingState, SearchProviderId, SearchSettings, SearchTestResult } from '@liberty/domain';
import { authHeaders, type TransportConfig } from './transport';

export function createOperatorClient(config: TransportConfig) {
  const request = async <Result>(path: string, method = 'GET', body?: unknown): Promise<Result> => {
    const hasBody = body !== undefined;
    const response = await (config.fetchFn ?? fetch)(`${config.origin.replace(/\/+$/, '')}/api/v1/${path}`, {
      method,
      headers: authHeaders(config, hasBody ? { 'content-type': 'application/json' } : undefined),
      ...(hasBody ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`Operator request failed (${response.status})`);
    return response.json() as Promise<Result>;
  };
  const artifactPath = (id: string) => `${config.origin.replace(/\/+$/, '')}/api/v1/artifacts/${encodeURIComponent(id)}`;
  return {
    submitScript: (input: Omit<JobSubmission, 'kind'> & Pick<ScriptJob, 'text'>) => createJobsClient(config).submit({ ...input, kind: 'script' }),
    async editArtifact(id: string, edit: ArtifactEdit): Promise<ArtifactConflict | { code: 'saved'; revision: number }> {
      const response = await (config.fetchFn ?? fetch)(artifactPath(id), {method:'PATCH', headers:authHeaders(config, {'content-type':'application/json'}), body:JSON.stringify(edit)});
      if (response.status === 409) return response.json() as Promise<ArtifactConflict>;
      if (!response.ok) throw new Error(`Artifact edit failed (${response.status})`);
      const result = await response.json() as {artifact:{headRev:number}};
      return {code:'saved',revision:result.artifact.headRev};
    },
    async exportArtifact(id: string, format: ArtifactDownload, revision?: number) {
      const response = await (config.fetchFn ?? fetch)(`${artifactPath(id)}/export/${format}${revision ? `?rev=${revision}` : ''}`, {headers:authHeaders(config)});
      if (!response.ok) throw new Error(`Export failed (${response.status})`);
      return response.blob();
    },
    pauseProspecting: (id: string) => request<{ responsibility: ProspectingState }>(`responsibilities/${encodeURIComponent(id)}/prospecting/pause`, 'POST', {}),
    resumeProspecting: (id: string) => request<{ responsibility: ProspectingState }>(`responsibilities/${encodeURIComponent(id)}/prospecting/resume`, 'POST', {}),
    async searchSettings(search?: Partial<Record<keyof SearchSettings, string | null>>) {
      return (await request<{ search: SearchSettings }>('settings', search ? 'PUT' : 'GET', search ? { search } : undefined)).search;
    },
    testSearch: (provider: SearchProviderId) => request<SearchTestResult>('research/search/test', 'POST', { provider }),
  };
}
