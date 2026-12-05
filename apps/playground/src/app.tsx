import { Toaster, TooltipProvider } from "@liberty/ds";
import { docPages, pages } from "./pages";
import { useRoute } from "./router";
import { Article } from "./shell/article";
import { DocsShell } from "./shell/docs-shell";
import { neighbours } from "./shell/nav";
import { NotFound } from "./shell/not-found";
import { TodayApp } from "./today/today-app";

function Routes() {
  const { path, hash } = useRoute();
  const page = docPages.find((candidate) => candidate.path === path);
  // Today is the app itself, full-screen, outside the docs chrome. The docs list it under Screens.
  if (path === "/today") return <TodayApp />;
  return (
    <DocsShell pages={pages} currentPath={page?.path}>
      {page ? (
        <Article title={page.title} summary={page.summary} {...neighbours(pages, page.path)}>
          <page.Body />
        </Article>
      ) : (
        <NotFound hash={hash} path={path} />
      )}
    </DocsShell>
  );
}

export function App() {
  return (
    <TooltipProvider>
      <Routes />
      <Toaster />
    </TooltipProvider>
  );
}
