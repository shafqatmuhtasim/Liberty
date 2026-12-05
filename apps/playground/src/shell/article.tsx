import type { ReactNode } from "react";
import { useEffect } from "react";
import { Pager } from "./pager";
import type { NavPage } from "./nav";

interface ArticleProps {
  title: string;
  summary: string;
  previous?: NavPage | undefined;
  next?: NavPage | undefined;
  children?: ReactNode;
}

/** One page: the title and its line, the sections, then Previous and Next. */
export function Article({ title, summary, previous, next, children }: ArticleProps) {
  useEffect(() => {
    document.title = `${title} - Liberty Design System`;
  }, [title]);
  return (
    <article className="flex flex-1 flex-col">
      <header className="flex flex-col gap-4 px-4 pt-12 pb-12 sm:px-12 sm:pt-16 sm:pb-14">
        <h1 className="text-display font-bold text-ink">{title}</h1>
        <p className="max-w-2xl text-subtitle text-ink-3">{summary}</p>
      </header>
      {children}
      <div className="mt-auto">
        <Pager previous={previous} next={next} />
      </div>
    </article>
  );
}
