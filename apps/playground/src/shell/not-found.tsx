import { hrefOf } from "../router";
import { Article } from "./article";
import { DocSection } from "./doc-section";

/** Shown inside the docs chrome for an address that is not a page. */
export function NotFound({ hash, path }: { hash: string; path: string }) {
  const component = /^\/component\/([a-z0-9-]+)$/.exec(path)?.[1];
  const title = component ? `No component called ${component}` : `Nothing at ${hash || "this address"}`;
  return (
    <Article title={title} summary="The address does not match a page in this design system.">
      <DocSection title="Where to next">
        <p className="text-body text-ink-3">
          Start from the{" "}
          <a href={hrefOf("/")} className="rounded-2xs font-medium text-accent-text">
            Introduction
          </a>
          , or search for a page with Ctrl K.
        </p>
      </DocSection>
    </Article>
  );
}
