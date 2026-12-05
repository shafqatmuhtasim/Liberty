import { Button, Card, ChipButton, Message, Presence, ProposalCard, Receipt, Thought } from "@liberty/ds";
import { CheckCircleIcon, DiscordLogoIcon, EnvelopeSimpleIcon } from "@phosphor-icons/react";
import { SignalGlyph } from "./icons";
import { PlanList } from "./plan";
import { ReleaseList } from "./release-list";
import { SleepChart } from "./sleep-chart";
import { PLAN } from "./data";
import { useToday } from "./today-context";
import type { Message as Line } from "./types";

function BlockCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card padding="none">
      <div className="p-3.5">
        <h3 className="mb-3 text-body-sm font-medium">{title}</h3>
        {children}
      </div>
    </Card>
  );
}

/** One line of a conversation, in the piece of the system made for it. */
export function MessageView({ line }: { line: Line }) {
  const { state, api, dispatch } = useToday();
  switch (line.who) {
    case "liber":
      return (
        <Message
          from="liber"
          {...(line.chips
            ? {
                replies: line.chips.map((chip) => (
                  <ChipButton
                    key={chip}
                    onClick={() => {
                      api.answerChip(line.id, chip);
                    }}
                  >
                    {chip}
                  </ChipButton>
                )),
              }
            : {})}
        >
          {line.text}
        </Message>
      );
    case "user":
      return <Message from="user">{line.text}</Message>;
    case "thought":
      return <Thought seconds={line.secs} avatar={<Presence size="sm" />} />;
    case "receipt":
      return (
        <Receipt
          state={line.undone ? "undone" : "done"}
          onAction={() => {
            dispatch({ type: "undo", id: line.id });
          }}
        >
          {line.text}
        </Receipt>
      );
    case "proposal":
      return (
        <ProposalCard
          source={line.source}
          sourceIcon={<DiscordLogoIcon size={14} />}
          title={line.text}
          state={line.status}
          addedText="Added to Minecraft"
          onAccept={() => {
            dispatch({ type: "proposal", id: line.id, status: "added" });
          }}
          onDismiss={() => {
            dispatch({ type: "proposal", id: line.id, status: "dismissed" });
          }}
          onUndo={() => {
            dispatch({ type: "proposal", id: line.id, status: "open" });
          }}
        />
      );
    case "quote":
      return (
        <blockquote className="arrive rounded-xl bg-sunken p-3.5">
          <p className="flex items-center gap-1.75 text-caption text-ink-3">
            <SignalGlyph icon={line.icon} size={14} />
            {line.source}
          </p>
          <p className="mt-1.5 text-label text-ink-2">{line.text}</p>
        </blockquote>
      );
    case "draft":
      return (
        <div className="arrive">
        <Card padding="none">
          <div className="p-3.5">
            <p className="flex items-center gap-1.75 text-caption text-ink-3">
              <EnvelopeSimpleIcon size={14} />
              Draft to {line.to}
            </p>
            <p className="mt-1.75 mb-3 text-body">{line.text}</p>
            <div className="flex items-center gap-2">
              {line.status === "sent" ? (
                <span className="flex h-8 items-center gap-1.75 text-label font-medium text-positive">
                  <CheckCircleIcon size={16} weight="fill" />
                  Sent at 09:42
                </span>
              ) : line.status === "confirm" ? (
                <>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      dispatch({ type: "draft", id: line.id, status: "sent" });
                    }}
                  >
                    Yes, send to {line.to}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      dispatch({ type: "draft", id: line.id, status: "draft" });
                    }}
                  >
                    Not yet
                  </Button>
                </>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    dispatch({ type: "draft", id: line.id, status: "confirm" });
                  }}
                >
                  Review and send
                </Button>
              )}
            </div>
          </div>
        </Card>
        </div>
      );
    case "block":
      if (line.kind === "sleep") {
        return (
          <BlockCard title="This week’s sleep">
            <SleepChart />
          </BlockCard>
        );
      }
      if (line.kind === "release") {
        return (
          <BlockCard title="VaultShop 2.4 release">
            <ReleaseList />
          </BlockCard>
        );
      }
      return (
        <BlockCard title={`Today, ${PLAN[state.energy].filter((id) => state.done.includes(id)).length} of ${PLAN[state.energy].length} done`}>
          <PlanList density="compact" showStart={false} />
        </BlockCard>
      );
  }
}

