import { Pill, Popover, PopoverPanel, Scenery, SceneryPicker, SceneryTitle, Segmented } from "@liberty/ds";
import { CalendarBlankIcon, ImageIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { PICKER_GROUPS, sceneryById } from "../../scenery/images";
import { Props, Section, Specimen, Stage } from "../parts";

const NOTHING = () => undefined;

/** Paper has no picture to put in a Scenery, so the live banner offers the others. */
const PICTURE_GROUPS = PICKER_GROUPS.filter((group) => group.title !== "Paper");

const ENERGY = [
  { value: "low", label: "Low battery" },
  { value: "normal", label: "Normal" },
  { value: "full", label: "Full send" },
] as const;

function Banner({ id, label }: { id: string; label: string }) {
  const image = sceneryById(id);
  return (
    <figure className="flex flex-col gap-3">
      <div className="w-full">
        <Scenery
          src={image.src}
          blurSrc={image.blur}
          position={image.banner}
          focus={image.focus}
          zoom={image.zoom}
          ink={image.ink}
          className="w-full"
          top={
            <Pill variant="glass" leading={<CalendarBlankIcon size={16} />}>
              Monday, 7 December
            </Pill>
          }
          head={
            <>
              <SceneryTitle as="h3" title="Good morning." subtitle="Short night. Three things today, and the scary one goes first." />
              <Segmented label={`Energy today, ${label}`} variant={image.ink === "light" ? "glass" : "sunken"} options={ENERGY} defaultValue="normal" />
            </>
          }
        />
      </div>
      <figcaption className="text-caption text-ink-3">{label}</figcaption>
    </figure>
  );
}

export function SceneryBannerPage() {
  const [id, setId] = useState("dusk");
  const [everywhere, setEverywhere] = useState("none");
  const image = sceneryById(id);
  return (
    <>
      <Section
        title="Ink"
        note="Every picture says which ink reads on it. Dark ink: the picture runs out into the canvas through a feathered mask and the type is dark. Light ink: a crisp 16px window with a soft dark floor under white type."
        code={`<Scenery
  src={dawn}
  position="0%"
  ink="dark"
  top={<Pill variant="glass">Monday, 7 December</Pill>}
  head={<SceneryTitle title="Good morning." subtitle="Short night." />}
/>`}
      >
        <Stage tone="surface">
          <div className="flex flex-col gap-10">
            <Banner id="dawn" label="Dark ink, Dawn" />
            <Banner id="natural-falls" label="Light ink, Falls" />
          </div>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Choose a picture. The new one fades in over the old in 520ms with the old still underneath, so changing again halfway shows no gap. Its ink and position come with it."
        code={`<Scenery src={image.src} position={image.banner} focus={image.focus} zoom={image.zoom} ink={image.ink} top={…} head={…} />

<Popover label="Scenery for Today" size="sm" trigger={<Pill as="button">Scenery</Pill>}>
  <Popover.Header title="Scenery for Today" />
  <SceneryPicker groups={groups} value={id} onValueChange={setId} onUseEverywhere={useEverywhere} />
</Popover>`}
      >
        <Stage tone="surface">
          <div>
            <Scenery
              src={image.src}
              blurSrc={image.blur}
              position={image.banner}
              focus={image.focus}
              zoom={image.zoom}
              ink={image.ink}
              className="w-full"
              top={
                <Popover
                  label="Scenery for Today"
                  align="start"
                  size="sm"
                  trigger={
                    <Pill variant="glass" as="button" leading={<ImageIcon size={16} />}>
                      Scenery
                    </Pill>
                  }
                >
                  <Popover.Header title="Scenery for Today" />
                  <SceneryPicker
                    groups={PICTURE_GROUPS}
                    value={id}
                    onValueChange={setId}
                    onUseEverywhere={(group) => {
                      setEverywhere(group.title);
                    }}
                  />
                </Popover>
              }
              head={<SceneryTitle as="h3" title="Good morning." subtitle={`${image.name}, ${image.ink} ink.`} />}
            />
          </div>
          <p role="status" className="mt-4 text-label text-ink-3">
            {everywhere === "none" ? "Every room keeps its own picture." : `Every room now uses the ${everywhere} set.`}
          </p>
        </Stage>
      </Section>

      <Section
        title="Picker"
        note="Thumbnails by set. Each set has a ghost action to use it on every room. The chosen one is ringed in 2px of ink with a gap the colour of the surface. Each set is a radio group: arrow keys move within it."
        code={`<SceneryPicker
  groups={groups}
  value="dawn"
  onValueChange={setId}
  onUseEverywhere={(group) => setEverywhere(group.title)}
/>`}
      >
        <Stage tone="sunken">
          <Specimen label="Inside a PopoverPanel">
            <PopoverPanel size="sm">
              <Popover.Header title="Scenery for Today" />
              <SceneryPicker groups={PICKER_GROUPS} value="dawn" onValueChange={NOTHING} onUseEverywhere={NOTHING} />
            </PopoverPanel>
          </Specimen>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "src", type: "string (required)", description: "The picture as a URL. The design system owns no pictures; the app passes them and their metadata." },
            { name: "blurSrc", type: "string", description: "A small blurred copy, drawn under the picture while it loads." },
            { name: "position", type: "string", description: "Where the picture sits vertically in the banner, such as 68%. Default 50%." },
            { name: "focus", type: "string", description: "Where the picture is held from side to side on a narrow banner, such as 94%. Keeps the subject in view. Default 50%." },
            { name: "zoom", type: "number", description: "How far the picture is enlarged on a narrow banner, to lift a subject out from under the title. Default 1." },
            { name: "ink", type: '"dark" | "light" (required)', description: "dark melts into the surface under dark type. light is a crisp window with white type." },
            { name: "top / head", type: "ReactNode", description: "The slots: a bar along the top, and the head at the bottom. Put a SceneryTitle in the head." },
            { name: "SceneryTitle", type: "{ title; subtitle?; as?: \"h1\" | \"h2\" | \"h3\" }", description: "The title in Inter at 34px and a line under it, in the banner's ink. Default h1." },
            { name: "SceneryPicker.groups", type: "{ title: string; choices: { id; name; src; position? }[] }[]", description: "Pictures grouped by set." },
            { name: "SceneryPicker.value / onValueChange", type: "string / (id) => void", description: "The chosen picture's id." },
            { name: "SceneryPicker.onUseEverywhere", type: "(group) => void", description: "Shows each set's action. Called with that set." },
          ]}
        />
      </Section>
    </>
  );
}
