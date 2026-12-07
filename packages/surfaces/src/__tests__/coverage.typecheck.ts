// Compiled by `tsc`, never run. Each expected error is the coverage gate doing its job: if one of these lines
// ever compiles, a variant could ship without a view and the typecheck fails on the unused directive.
import type { Proposal } from "@liberty/domain";
import type { Component, ProposalViews, SurfaceCoverage } from "../coverage";
import { SURFACE_COVERAGE } from "../coverage";

declare const View: Component<{ readonly proposal: Proposal }>;

// @ts-expect-error a ProposalReason without a view (here `conflict`) fails tsc
export const missingReason: ProposalViews = { tainted: View, hedged: View, remember: View };

// @ts-expect-error the whole coverage map cannot drop a section
export const missingSection: SurfaceCoverage = { ...SURFACE_COVERAGE, proposals: undefined };

// @ts-expect-error an outcome cannot be left out either: `rejected` needs a view
export const missingOutcome: SurfaceCoverage["outcomes"] = { committed: "silent", proposed: "silent", diary_only: "silent" };

export const complete: SurfaceCoverage = SURFACE_COVERAGE;
