import { useLiberty } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import { Card } from "@liberty/ds";
import type { AnyOp, Item, ItemId, ItemReader, KindName, NonEmpty, SpaceId } from "@liberty/domain";
import type { Component, ModuleBlockProps } from "@liberty/module-sdk";
import { Component as ReactComponent, createContext, use, useSyncExternalStore } from "react";
import type { ComponentType, ReactNode } from "react";
import { useCommit } from "./actions";

/** A module's block as its `web` export declares it. The SDK keeps blocks free of React; on the web every one is a component. */
export type ModuleBlock = Component<ModuleBlockProps>;

/** `moduleId` → `blockId` → block, e.g. `{ agents: agentsWeb.blocks, releases: releasesWeb.blocks }`. */
export type ModuleBlockRegistry = Readonly<Record<string, Readonly<Record<string, ModuleBlock>>>>;

const RegistryContext = createContext<ModuleBlockRegistry>({});

export function ModuleRegistryProvider({ modules, children }: { modules: ModuleBlockRegistry; children: ReactNode }) {
  return <RegistryContext value={modules}>{children}</RegistryContext>;
}

/**
 * The registered block, or null. Ids can come from a Liber reply, so only a module's own keys count: "__proto__/toString"
 * finds nothing.
 */
export function useModuleBlock(moduleId: string, blockId: string): ComponentType<ModuleBlockProps> | null {
  const registry = use(RegistryContext);
  if (!Object.hasOwn(registry, moduleId)) return null;
  const blocks = registry[moduleId];
  if (blocks === undefined || !Object.hasOwn(blocks, blockId)) return null;
  const block = blocks[blockId];
  return block === undefined ? null : (block as ComponentType<ModuleBlockProps>);
}

const readers = new WeakMap<LibertyStore, ItemReader>();

/** A fresh face on the same replica after every change, so a block that reads it in render draws again. */
function freshReader(store: LibertyStore): ItemReader {
  const reader: ItemReader = {
    get<K extends KindName>(id: ItemId<K>): Item<K> | undefined {
      return store.get(id);
    },
    list<K extends KindName>(kind: K, spaceId?: SpaceId): readonly Item<K>[] {
      return store.list(kind, spaceId);
    },
  };
  readers.set(store, reader);
  return reader;
}

function useLiveReader(store: LibertyStore): ItemReader {
  return useSyncExternalStore(
    (changed) =>
      store.subscribe(() => {
        freshReader(store);
        changed();
      }),
    () => readers.get(store) ?? freshReader(store),
  );
}

/** One module's mistake stays inside its own card. */
class BlockBoundary extends ReactComponent<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export interface ModuleBlockSlotProps {
  readonly moduleId: string;
  readonly blockId: string;
  readonly space: SpaceId | null;
  readonly params?: Readonly<Record<string, unknown>>;
  /** False shows the block as a snapshot: it reads, and its controls rest. */
  readonly live?: boolean;
  /** The toast line after the block's change lands. */
  readonly done?: string;
  /** Shown when no module has registered this block. */
  readonly fallback?: ReactNode;
}

function Unavailable({ moduleId }: { moduleId: string }) {
  return (
    <Card padding="md">
      <p className="text-label text-ink-3">The {moduleId} module couldn’t draw this block.</p>
    </Card>
  );
}

const NO_PARAMS: Readonly<Record<string, unknown>> = {};

/** A module block on the live replica: it re-reads on every change and its changes commit with Undo. */
export function ModuleBlockSlot({ moduleId, blockId, space, params = NO_PARAMS, live = true, done = "Saved", fallback = null }: ModuleBlockSlotProps) {
  const Block = useModuleBlock(moduleId, blockId);
  const store = useLiberty();
  const read = useLiveReader(store);
  const commit = useCommit();
  if (Block === null) return fallback;
  const submit = (...ops: NonEmpty<AnyOp>) => {
    const [first, ...rest] = ops;
    void commit(done, first, ...rest);
  };
  return (
    <BlockBoundary fallback={<Unavailable moduleId={moduleId} />}>
      <Block space={space} params={params} live={live} read={read} submit={submit} />
    </BlockBoundary>
  );
}
