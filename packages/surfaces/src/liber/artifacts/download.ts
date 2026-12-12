import type { ArtifactKind } from "@liberty/domain";
import { EXPORT_FORMATS, PRINT_SANDBOX, exportArtifact, renderDocument, slugify } from "@liberty/domain";
import { saveBlob } from "./api";

export interface Choice {
  readonly id: string;
  readonly label: string;
  /** Made by the server, or in this browser from the same words. */
  readonly where: "server" | "browser";
}

/** Every download a format offers: the server's files, plus PDF everywhere a page can print and PNG for a chart. */
export function downloadChoices(kind: ArtifactKind): readonly Choice[] {
  const server = EXPORT_FORMATS[kind].map((f): Choice => ({ id: f.id, label: f.label, where: "server" }));
  const browser: Choice[] = [];
  if (kind !== "prototype") browser.push({ id: "pdf", label: "PDF", where: "browser" });
  if (kind === "chart") browser.push({ id: "png", label: "PNG image", where: "browser" });
  return [...server, ...browser];
}

/**
 * Prints the rendered page. The frame may touch its parent but cannot run script (its page has no scripts and a
 * policy of none), so printing never executes the output.
 */
export function printPdf(kind: ArtifactKind, title: string, body: string): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", PRINT_SANDBOX);
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;inset-inline-end:0;inset-block-end:0;width:0;height:0;border:0";
  frame.srcdoc = renderDocument(kind, title, body);
  frame.addEventListener("load", () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => {
      frame.remove();
    }, 60_000);
  });
  document.body.append(frame);
}

/** A chart as a PNG at twice its size, drawn from its own SVG. */
export async function chartPng(title: string, body: string): Promise<string | null> {
  const svg = exportArtifact("chart", title, body, "svg");
  if (!svg || typeof svg.data !== "string") return "This chart could not be drawn.";
  const url = URL.createObjectURL(new Blob([svg.data], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = (image.naturalWidth || 640) * 2;
    canvas.height = (image.naturalHeight || 360) * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "This browser cannot draw images.";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/png");
    });
    if (!blob) return "The image could not be made.";
    saveBlob(blob, `${slugify(title)}.png`);
    return null;
  } catch {
    return "This chart could not be drawn.";
  } finally {
    URL.revokeObjectURL(url);
  }
}
