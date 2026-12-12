import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type {
  CardMeta,
  CardView,
  Item,
  ItemId,
  KindName,
  LockdownStatus,
  Proposal,
  Receipt,
  SpaceId,
  StreamRef,
  SyncStatus,
  ThreadSummary,
} from '@liberty/domain';
import type { ChatChannel, LibertyStore } from './store';
import type { TemporaryChat, TemporaryState } from './temporary';

const LibertyContext = createContext<LibertyStore | null>(null);

export interface LibertyProviderProps {
  readonly store: LibertyStore;
  readonly children: ReactNode;
}

export function LibertyProvider({ store, children }: LibertyProviderProps) {
  return <LibertyContext.Provider value={store}>{children}</LibertyContext.Provider>;
}

export function useLiberty(): LibertyStore {
  const store = useContext(LibertyContext);
  if (!store) {
    throw new Error('useLiberty() must be used inside <LibertyProvider>');
  }
  return store;
}

export function useItem<K extends KindName>(id: ItemId<K>): Item<K> | undefined {
  const store = useLiberty();
  return useSyncExternalStore(
    store.subscribe,
    () => store.get(id),
    () => store.get(id),
  );
}

export function useItems<K extends KindName>(kind: K, spaceId?: SpaceId): readonly Item<K>[] {
  const store = useLiberty();
  return useSyncExternalStore(
    store.subscribe,
    () => store.list(kind, spaceId),
    () => store.list(kind, spaceId),
  );
}

export function useProposals(): readonly Proposal[] {
  const store = useLiberty();
  return useSyncExternalStore(store.subscribe, store.proposals, store.proposals);
}

export function useReceipts(): readonly Receipt[] {
  const store = useLiberty();
  return useSyncExternalStore(store.subscribe, store.receipts, store.receipts);
}

export function useCards(spaceId?: SpaceId): readonly CardMeta[] {
  const store = useLiberty();
  return useSyncExternalStore(
    store.subscribe,
    () => store.cards(spaceId),
    () => store.cards(spaceId),
  );
}

export function useCardViews(spaceId?: SpaceId): readonly CardView[] {
  const store = useLiberty();
  return useSyncExternalStore(
    store.subscribe,
    () => store.cardViews(spaceId),
    () => store.cardViews(spaceId),
  );
}

export function useSyncStatus(): SyncStatus {
  const store = useLiberty();
  return useSyncExternalStore(store.subscribe, store.status, store.status);
}

export function useLockdownStatus(): LockdownStatus | 'pc_offline' {
  const store = useLiberty();
  return useSyncExternalStore(store.subscribe, store.lockdownState, store.lockdownState);
}

/** Every conversation: Main chat, Space chats and threads, with this device's unread marks. */
export function useThreads(): readonly ThreadSummary[] {
  const store = useLiberty();
  return useSyncExternalStore(store.subscribe, store.threads, store.threads);
}

/**
 * A chat that lives only in this component. It opens when `active` turns on and is closed, with every line dropped, when it
 * turns off or the component goes away.
 */
export function useTemporaryChat(active: boolean): { readonly chat: TemporaryChat | null; readonly state: TemporaryState } {
  const store = useLiberty();
  const [chat, setChat] = useState<TemporaryChat | null>(null);
  useEffect(() => {
    if (!active) return;
    const opened = store.openTemporary();
    setChat(opened);
    return () => {
      opened.close();
      setChat(null);
    };
  }, [active, store]);
  const state = useSyncExternalStore(chat ? chat.subscribe : noop, chat ? chat.state : closedState, closedState);
  return { chat, state };
}

const noop = () => () => {};
const closedState = (): TemporaryState => CLOSED;
const CLOSED: TemporaryState = { lines: [], streaming: '', running: false, failed: false, closed: true };

export function useChat(stream: StreamRef): {
  readonly channel: ChatChannel;
  readonly messages: ReturnType<ChatChannel['messages']>;
  readonly activeTurn: ReturnType<ChatChannel['activeTurn']>;
  readonly taint: ReturnType<ChatChannel['taint']>;
} {
  const store = useLiberty();
  const channel = store.chat(stream);
  const messages = useSyncExternalStore(store.subscribe, channel.messages, channel.messages);
  const activeTurn = useSyncExternalStore(store.subscribe, channel.activeTurn, channel.activeTurn);
  const taint = useSyncExternalStore(store.subscribe, channel.taint, channel.taint);
  return { channel, messages, activeTurn, taint };
}
