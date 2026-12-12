import { useCallback, useEffect, useState } from "react";
import { listArtifacts } from "./api";
import type { ArtifactSummaryWire } from "./model";

/** Prefix of a Docs selection that names a Library output instead of a note or page. */
export const OUTPUT_PREFIX = "artifact:";

export const outputKey = (id: string): string => `${OUTPUT_PREFIX}${id}`;
export const outputIdOf = (key: string | null): string | null => (key?.startsWith(OUTPUT_PREFIX) ? key.slice(OUTPUT_PREFIX.length) : null);

/** The outputs saved to one Space, newest first, with a reload for when one is edited, archived or deleted. */
export function useSpaceOutputs(spaceId: string): { readonly outputs: readonly ArtifactSummaryWire[]; readonly reload: () => void } {
  const [outputs, setOutputs] = useState<readonly ArtifactSummaryWire[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void listArtifacts({ space: spaceId }).then((res) => {
      if (live) setOutputs(res.ok ? res.value.items : []);
    });
    return () => {
      live = false;
    };
  }, [spaceId, tick]);
  const reload = useCallback(() => {
    setTick((n) => n + 1);
  }, []);
  return { outputs, reload };
}
