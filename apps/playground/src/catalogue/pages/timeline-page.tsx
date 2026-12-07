import { Card, Timeline, TimelineItem } from "@liberty/ds";
import { Props, Section, Stage } from "../parts";

export function TimelinePage() {
  return (
    <>
      <Section
        title="Past, now and future"
        note="A rail runs through every marker. Past rows are muted, the now row is terracotta and a little bolder."
        code={`<Timeline label="Your day">
  <TimelineItem state="past" time="08:15" title="Review pull requests" note="Zitemaker" />
  <TimelineItem state="now" time="09:41" title="Now" />
  <TimelineItem time="10:00" title="Write the changelog" note="VaultShop 2.4" />
</Timeline>`}
      >
        <Stage tone="surface">
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <Timeline label="Your day">
              <TimelineItem state="past" time="07:30" title="Wake, no phone" />
              <TimelineItem state="past" time="08:15" title="Review pull requests" note="Zitemaker" />
              <TimelineItem state="now" time="09:41" title="Now" />
              <TimelineItem time="10:00" title="Write the changelog" note="VaultShop 2.4" />
              <TimelineItem time="13:00" title="Lunch" />
              <TimelineItem time="17:00" title="Gym" note="your usual slot" />
            </Timeline>
          </div>
          <Card padding="lg">
            <Timeline label="Your day on a card" surface="raised">
              <TimelineItem state="past" time="07:30" title="Wake, no phone" />
              <TimelineItem state="now" time="09:41" title="Now" />
              <TimelineItem time="10:00" title="Write the changelog" note="VaultShop 2.4" />
              <TimelineItem time="17:00" title="Gym" />
            </Timeline>
          </Card>
        </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "Timeline label", type: "string (required)", description: "Names the list." },
            { name: "Timeline surface", type: '"surface" | "raised" | "sunken"', description: "What the list sits on, so hollow markers match it. Default surface." },
            { name: "TimelineItem time", type: "string (required)", description: 'Such as "09:30". Tabular figures.' },
            { name: "TimelineItem title / note", type: "ReactNode", description: "The title, and a quiet note at the end of the row." },
            { name: "TimelineItem leading", type: "ReactNode", description: "Before the title, such as a Monogram." },
            { name: "TimelineItem state", type: '"past" | "now" | "future"', description: "Default future. now sets aria-current=time." },
          ]}
        />
      </Section>
    </>
  );
}
