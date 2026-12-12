/** The pages of the operator surface that the shell links to. The shell owns this list; `liber/operator-panel.tsx` draws them. */
export type OperatorPage = "activity" | "responsibilities" | "automations" | "library" | "skills";

export const OPERATOR_PAGES: readonly OperatorPage[] = ["activity", "responsibilities", "automations", "library", "skills"];

export const OPERATOR_PAGE_NAME: Readonly<Record<OperatorPage, string>> = {
  activity: "Activity",
  responsibilities: "Responsibilities",
  automations: "Automations",
  library: "Library",
  skills: "Skills",
};

export const isOperatorPage = (value: string | null): value is OperatorPage => value !== null && (OPERATOR_PAGES as readonly string[]).includes(value);
