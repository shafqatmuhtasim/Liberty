/**
 * Reads a request body without ever holding more than `maxBytes` of it. A declared length over the cap is refused
 * before a byte is read, and a stream that outgrows the cap (or lies about its length) is cancelled mid-way.
 */
export async function readBoundedText(req: Request, maxBytes: number): Promise<string> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) throw new TypeError('body is too large');
  const reader = req.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new TypeError('body is too large');
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export type JsonObject = Readonly<Record<string, unknown>>;

/** A JSON object body, or a TypeError (the app answers those with 400). An empty body is `{}`. */
export async function readBoundedJson(req: Request, maxBytes: number): Promise<JsonObject> {
  const text = await readBoundedText(req, maxBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text === '' ? '{}' : text);
  } catch {
    throw new TypeError('body must be JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new TypeError('body must be a JSON object');
  return parsed as JsonObject;
}
