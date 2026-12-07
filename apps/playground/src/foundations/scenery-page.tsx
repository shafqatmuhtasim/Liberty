import { SCENERY, SCENERY_GROUPS, sceneryById } from "../scenery/images";
import { DocSection, Subhead } from "../shell/doc-section";

const MODEL = [
  { title: "A place, not a gradient", line: "A real painted or photographed place across the top of a room, with its picture held so the right part of it shows. There are no gradient backgrounds." },
  { title: "Not an icon", line: "A picture is never cropped into an icon. Spaces are orbs and Liber is a bloom on a quiet tile." },
  { title: "A small catalogue", line: "Dawn, Golden hour and Night are one ridgeline at three hours. Cabin, Falls and Oasis are photographs. Paper has no picture at all. Each room has a current one, and a popover changes it for a room or for all." },
  { title: "Night is Lockdown's", line: "Lockdown is the same ridgeline after dark, behind the sidebar as well as the frame, darkened where you read." },
] as const;

export function SceneryPage() {
  const dark = sceneryById("dawn");
  const light = sceneryById("natural-falls");
  return (
    <>
      <DocSection title="The model" description="Colour and warmth come from pictures, not from chrome. The interface stays on calm zinc and lets scenery carry the mood.">
        <ul className="grid gap-x-12 gap-y-6 sm:grid-cols-2">
          {MODEL.map((item) => (
            <li key={item.title} className="flex flex-col gap-1">
              <h3 className="text-body font-bold text-ink">{item.title}</h3>
              <p className="text-body text-ink-3">{item.line}</p>
            </li>
          ))}
        </ul>
      </DocSection>

      <DocSection title="Ink" description="Every picture says which ink reads on it. Dark ink melts into the surface; light ink sits in a crisp window.">
        <div className="grid gap-6 md:grid-cols-2">
          <figure className="flex flex-col gap-3">
            <div className="relative flex h-44 items-end overflow-hidden rounded-xl bg-surface">
              <img src={dark.src} alt="" className="absolute inset-0 size-full object-cover" />
              <div className="absolute inset-0 bg-linear-to-b from-transparent to-surface" />
              <p className="relative px-5 pb-4 text-heading font-bold text-ink">Good morning</p>
            </div>
            <figcaption className="flex flex-col gap-0.5">
              <span className="text-body font-bold text-ink">Dark ink</span>
              <span className="text-label text-ink-3">The picture is feathered into the canvas before any card starts, and the text over it is dark. Dawn, Golden hour and Paper.</span>
            </figcaption>
          </figure>
          <figure className="flex flex-col gap-3">
            <div className="relative flex h-44 items-end overflow-hidden rounded-xl">
              <img src={light.src} alt="" className="absolute inset-0 size-full object-cover" />
              <div className="absolute inset-0 bg-linear-to-t from-lock-floor/60 to-transparent" />
              <p className="relative px-5 pb-4 text-heading font-bold text-ink-inverse">Good morning</p>
            </div>
            <figcaption className="flex flex-col gap-0.5">
              <span className="text-body font-bold text-ink">Light ink</span>
              <span className="text-label text-ink-3">A crisp rounded window with a soft dark floor under white text. Night and the natural photographs.</span>
            </figcaption>
          </figure>
        </div>
      </DocSection>

      <DocSection title="The pictures" description="Seven scenes in three sets. The photographs are licensed to this project and never published.">
        <div className="flex flex-col gap-10">
          {SCENERY_GROUPS.map((group) => (
            <div key={group} className="flex flex-col gap-4">
              <Subhead>{group}</Subhead>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
                {SCENERY.filter((image) => image.group === group).map((image) => (
                  <li key={image.id} className="flex flex-col gap-3">
                    <img src={image.thumb} alt={`${image.name}, ${image.group.toLowerCase()} scenery`} className="aspect-video w-full rounded-lg object-cover shadow-edge" />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-label font-medium text-ink">{image.name}</span>
                      <span className="text-caption text-ink-3">{image.ink} ink</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </DocSection>
    </>
  );
}
