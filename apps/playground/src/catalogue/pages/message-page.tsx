import { ChipButton, Message } from "@liberty/ds";
import { Cell, Props, Section, Stage } from "../parts";

export function MessagePage() {
  return (
    <>
      <Section
        title="Voices"
        note="Liber speaks in Inter, in a soft pale bubble. You speak in a cobalt bubble with white type. Both have 20px corners and a sharper 6px one at the bottom, on the side the line comes from."
        code={`<Message from="liber">Morning. You were up until 01:20, so I kept today to three things.</Message>
<Message from="user">ugh the sign bug is lowkey scaring me</Message>`}
      >
        <Stage tone="raised">
          <div className="flex max-w-md flex-col gap-3.5">
            <Cell label="Liber">
              <Message from="liber">Morning. You were up until 01:20, so I kept today to three things.</Message>
            </Cell>
            <Cell label="You" align="end">
              <Message from="user" className="self-end">ugh the sign bug is lowkey scaring me</Message>
            </Cell>
          </div>
        </Stage>
      </Section>

      <Section
        title="Quick replies"
        note="A row of ChipButtons under Liber's bubble."
        code={`<Message
  from="liber"
  replies={
    <>
      <ChipButton>Shrink it</ChipButton>
      <ChipButton>Not yet</ChipButton>
    </>
  }
>
  It's probably one listener that saves too early. Want only the first five minutes of it?
</Message>`}
      >
        <Stage tone="raised">
          <div className="max-w-md">
            <Message
              from="liber"
              replies={
                <>
                  <ChipButton>Shrink it</ChipButton>
                  <ChipButton>Not yet</ChipButton>
                </>
              }
            >
              It's probably one listener that saves too early. Want only the first five minutes of it?
            </Message>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "from", type: '"liber" | "user" (required)', description: "Whose line it is. liber is a pale bubble on the start side; user is a cobalt bubble on the right." },
            { name: "children", type: "ReactNode (required)", description: "The line." },
            { name: "replies", type: "ReactNode", description: "ChipButtons under Liber's line. Ignored for the user." },
            { name: "repliesLabel", type: "string", description: "Names the row for screen readers. Default Quick replies." },
          ]}
        />
      </Section>
    </>
  );
}
