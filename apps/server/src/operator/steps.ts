import { scriptRunner, type ScriptDependencies } from './script';
import type { SearchSettings } from '@liberty/domain';
import { configuredSearch } from '../research/config';
import type { Integrations } from '../integrations';
import type { JobStep, JobSteps } from '../jobs';
import { createResearchStep, openStreetMapProvider, ResearchError, type ResearchDeps } from '../research';
import { authorOutput } from './author';
import { CapacityPause, type OperatorCapacity } from './capacity';
import { pipelineSnapshot } from './pipeline';

interface StepDependencies extends ScriptDependencies {
  readonly integrations: Pick<Integrations, 'lookup' | 'read'>;
  readonly capacity: Pick<OperatorCapacity, 'enabled' | 'analyze'>;
  /** Optional search is enabled only by the owner configuring a key for this purpose. */
  readonly search?: () => SearchSettings;
  readonly searchKey?: string;
  readonly overpassUrl?: string;
  readonly research?: Pick<ResearchDeps, 'fetcher' | 'providers' | 'now'>;
}

function researchRunner({ integrations, capacity, search, searchKey, overpassUrl, research }: StepDependencies): JobStep {
  let endpoint = overpassUrl;
  let directory = openStreetMapProvider({ overpassUrl });
  const common: ResearchDeps = { lookup: integrations.lookup, providers: plan => {
    const config = search?.() ?? { braveApiKey: searchKey, overpassUrl };
    if (endpoint !== config.overpassUrl) {
      endpoint = config.overpassUrl;
      directory = openStreetMapProvider({ overpassUrl: endpoint });
    }
    return configuredSearch(config, Boolean(plan.category && plan.place), directory);
  }, ...research };
  const read = createResearchStep(common);
  const analyze = createResearchStep({ ...common, synthesize: (goal, pages, signal, onSource) => capacity.analyze(goal, pages, signal, onSource) });
  return async (input) => {
    try {
      return await (capacity.enabled() ? analyze(input) : read(input));
    } catch (error) {
      if (!(error instanceof ResearchError) || error.code !== 'discovery_unavailable') throw error;
      return { state: 'waiting_capacity', progress: 'No search source could answer this request. Use Steer to add public links, or configure a search provider.' };
    }
  };
}

function artifactRunner(capacity: StepDependencies['capacity']): JobStep {
  return async ({ text, signal }) => {
    try {
      const reported: { source?: string } = {};
      const draft = await authorOutput(capacity, text, signal, undefined, (source) => {
        reported.source = source.slice(0, 120);
      });
      return { state: 'done', ...draft, ...(reported.source ? { progress: `Finished. Drafted by ${reported.source}.` } : {}) };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CapacityPause) return { state: 'waiting_capacity', progress: error.message };
      throw error;
    }
  };
}

/** No connector dispatch or mutation port is available to the model or to a research job. */
export function operatorSteps(deps: StepDependencies) {
  return {
    research: researchRunner(deps),
    script: scriptRunner(deps),
    artifact: artifactRunner(deps.capacity),
    pipeline: ({ signal }) => pipelineSnapshot(deps.integrations.read, signal),
  } satisfies JobSteps;
}
