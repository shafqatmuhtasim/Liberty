import { useState } from "react";

export interface Layer<T> {
  item: T;
  /** The newest layer is open. Every layer it replaced is closed and waits to be released. */
  open: boolean;
}

const MAX_LAYERS = 4;

/**
 * A stack of the things that were current, newest on top. When `current` changes, the old layers
 * close and a new open one is added; each closed layer stays until `release` is called for it,
 * so it can fade out (or sit underneath while the new one fades in) and be interrupted at any
 * moment by the next change. `idOf` must tell two different items apart.
 */
export function useLayers<T>(current: T | null, idOf: (item: T) => string) {
  const [layers, setLayers] = useState<readonly Layer<T>[]>(current === null ? [] : [{ item: current, open: true }]);
  const top = layers.find((layer) => layer.open);
  const topId = top ? idOf(top.item) : null;
  const currentId = current === null ? null : idOf(current);
  if (topId !== currentId) {
    const closed = layers.map((layer) => ({ ...layer, open: false }));
    const next = current === null ? closed : [...closed, { item: current, open: true }];
    setLayers(next.slice(-MAX_LAYERS));
  }
  const release = (keep: (item: T) => boolean) => {
    setLayers((all) => all.filter((layer) => layer.open || keep(layer.item)));
  };
  return { layers, release };
}
