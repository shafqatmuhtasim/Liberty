export const SYSTEM_ONE_PROVIDERS = ['jev', 'fast_llm', 'heuristic'] as const;
export type SystemOneProvider = (typeof SYSTEM_ONE_PROVIDERS)[number];

export type SystemOneQuestion =
  | { readonly kind: 'noul'; readonly prompt: string; readonly context?: string }
  | { readonly kind: 'choice'; readonly prompt: string; readonly options: readonly string[]; readonly context?: string }
  | { readonly kind: 'score'; readonly prompt: string; readonly min?: number; readonly max?: number; readonly context?: string };

export type SystemOneVerdict =
  | {
      readonly kind: 'noul';
      readonly answer: boolean;
      readonly confidence: number;
      readonly provider: SystemOneProvider;
      readonly latencyMs: number;
      readonly fallbackUsed: boolean;
    }
  | {
      readonly kind: 'choice';
      readonly choice: string;
      readonly confidence: number;
      readonly provider: SystemOneProvider;
      readonly latencyMs: number;
      readonly fallbackUsed: boolean;
    }
  | {
      readonly kind: 'score';
      readonly score: number;
      readonly provider: SystemOneProvider;
      readonly latencyMs: number;
      readonly fallbackUsed: boolean;
    };

export interface SystemOneConfig {
  readonly provider: SystemOneProvider;
  readonly jevUrl: string;
  readonly jevApiKey: string;
  readonly jevModel: string;
  readonly timeoutMs: number;
}

export interface SystemOnePort {
  ask(question: SystemOneQuestion, signal?: AbortSignal): Promise<SystemOneVerdict>;
  provider(): SystemOneProvider;
}

export function isSystemOneProvider(value: unknown): value is SystemOneProvider {
  return value === 'jev' || value === 'fast_llm' || value === 'heuristic';
}
