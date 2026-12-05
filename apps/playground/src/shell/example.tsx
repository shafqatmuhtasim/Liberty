import type { ReactNode } from "react";
import { CodeBlock } from "./code-block";

/** A preview box and its code, in one hairline frame: the stage above, the highlighted source beneath. */
export function Example({ code, children }: { code: string; children: ReactNode }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-line">
      <div className="flex flex-col divide-y divide-line">{children}</div>
      <div className="border-t border-line">
        <CodeBlock code={code} />
      </div>
    </div>
  );
}
