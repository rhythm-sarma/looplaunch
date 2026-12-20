/** Draws a lucide icon as a PNG, for files that can't hold an SVG (the Excel download). Browser only. */

import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { LucideIcon } from "lucide-react";

export async function iconPng(Icon: LucideIcon, color: string, size = 96): Promise<Uint8Array> {
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(createElement(Icon, { size, color })));
  const svg = host.innerHTML;
  root.unmount();

  const image = new Image(size, size);
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.drawImage(image, 0, 0, size, size);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The browser couldn't draw the icon");
  return new Uint8Array(await blob.arrayBuffer());
}
