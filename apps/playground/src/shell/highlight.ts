/**
 * A very small tokenizer for the code on the docs pages: JSX and TypeScript snippets only.
 * Each kind maps to a colour token (code-keyword, code-string...) set in tokens.css.
 */

export type CodeKind = "plain" | "keyword" | "string" | "property" | "value" | "comment";

export interface CodeToken {
  text: string;
  kind: CodeKind;
}

export const CODE_CLASS: Readonly<Record<CodeKind, string>> = {
  plain: "text-ink-2",
  keyword: "text-code-keyword",
  string: "text-code-string",
  property: "text-code-property",
  value: "text-code-value",
  comment: "text-code-comment",
};

const RULES: readonly (readonly [kind: CodeKind, pattern: string])[] = [
  ["comment", String.raw`\/\/[^\n]*|\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}`],
  ["string", String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|` + "`(?:[^`\\\\]|\\\\.)*`"],
  ["keyword", String.raw`<\/?[A-Za-z][\w.]*|\b(?:import|from|export|const|let|return|function|type|interface|as)\b`],
  ["property", String.raw`[A-Za-z_][\w-]*(?==)|\b[a-zA-Z_]\w*(?=\??:)`],
  ["value", String.raw`\b(?:true|false|null|undefined)\b|\b\d+(?:\.\d+)?\b`],
];

const MATCHER = new RegExp(RULES.map(([, pattern]) => `(${pattern})`).join("|"), "g");

/** Splits `code` into runs of one kind each. Nothing is dropped: joining the text gives the source back. */
export function tokenize(code: string): readonly CodeToken[] {
  const tokens: CodeToken[] = [];
  let cursor = 0;
  for (const match of code.matchAll(MATCHER)) {
    const index = match.index;
    if (index > cursor) tokens.push({ text: code.slice(cursor, index), kind: "plain" });
    const group = match.findIndex((part, position) => position > 0 && part !== undefined) - 1;
    tokens.push({ text: match[0], kind: RULES[group]?.[0] ?? "plain" });
    cursor = index + match[0].length;
  }
  if (cursor < code.length) tokens.push({ text: code.slice(cursor), kind: "plain" });
  return tokens;
}
