import { cn } from "@liberty/ds";
import type { SettingsTab } from "./context";
import { ConversationBody, ConversationFooter, renderedDecisionIds } from "./conversation";
import type { Conversation } from "./conversation";
import { NewChatIntro, NewChatOffers } from "./new-chat";
import { useOperatorSlots } from "./operator-slots";

export interface ConversationLayoutProps {
  readonly convo: Conversation;
  readonly openSettings: (tab?: SettingsTab) => void;
  readonly locked: boolean;
}

/** Anything already waiting on this stream still shows on a new chat, under the starters. */
function Waiting({ convo }: { convo: Conversation }) {
  const { Feed, DecisionFeed } = useOperatorSlots();
  return (
    <div className="flex flex-col gap-4 px-4 pt-4 empty:hidden">
      <DecisionFeed stream={convo.stream} renderedIds={renderedDecisionIds(convo.visible)} />
      <Feed stream={convo.stream} />
    </div>
  );
}

/**
 * One conversation, filling its pane: a chat with nothing in it centres the composer between one question and three
 * starters; otherwise the messages scroll above a docked composer. It is the same composer in both, so the first
 * message, or history arriving, moves it without losing the draft, the caret or focus.
 */
export function ConversationLayout({ convo, openSettings, locked }: ConversationLayoutProps) {
  const empty = convo.isEmptyChat;
  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", empty && "overflow-y-auto scrollbar-quiet")}>
      <div className={empty ? "my-auto flex w-full flex-col pt-6 pb-[7vh]" : "flex min-h-0 flex-1 flex-col"}>
        {empty ? (
          <NewChatIntro key="intro" />
        ) : (
          <div key="transcript" className="min-h-0 flex-1 overflow-y-auto scrollbar-quiet">
            <div className="mx-auto flex min-h-full w-full max-w-180 flex-col">
              <ConversationBody convo={convo} openSettings={openSettings} />
            </div>
          </div>
        )}
        <div key="composer" className="mx-auto w-full max-w-184 shrink-0">
          <ConversationFooter convo={convo} locked={locked} menuPlacement={empty ? "bottom" : "top"} tall={empty} />
        </div>
        {empty ? (
          <div key="offers" className="mx-auto w-full max-w-184">
            <NewChatOffers
              onStart={convo.prefill}
              onConnect={() => {
                openSettings("connectors");
              }}
            />
            <Waiting convo={convo} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
