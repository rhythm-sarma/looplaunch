/**
 * Reads request bodies up to a size, so one huge upload can't fill the server's memory and take the
 * app down. Next.js has no limit of its own for API routes: request.json() and request.formData()
 * read whatever is sent.
 */

/** Plenty: the biggest real one is a new analysis carrying a pitch deck's text (20,000 characters). */
const MAX_JSON_BYTES = 256 * 1024;

async function readBody(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("The request body is too large.");
    }
    chunks.push(value);
  }
}

/** The JSON object in the body, or {} when there isn't one or it's over the limit. */
export async function readJson(request: Request, maxBytes = MAX_JSON_BYTES): Promise<Record<string, unknown>> {
  try {
    const data: unknown = JSON.parse(new TextDecoder().decode(await readBody(request, maxBytes)));
    return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** request.formData() with a limit. Throws when the body isn't a form or is over it. */
export async function readForm(request: Request, maxBytes: number): Promise<FormData> {
  const body = await readBody(request, maxBytes);
  return new Response(body, { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData();
}
