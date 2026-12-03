export async function readJsonWithLimit(
  req: Request,
  maxBytes: number,
  options: { allowEmpty?: boolean } = {}
): Promise<
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string }
> {
  const lenHeader = req.headers.get("content-length");
  if (lenHeader !== null) {
    const declared = Number(lenHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, status: 413, error: "payload too large" };
    }
  }

  let rawText = "";
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, status: 413, error: "payload too large" };
        }
        chunks.push(value);
      }
    }
    rawText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf-8");
  } else {
    rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf-8") > maxBytes) {
      return { ok: false, status: 413, error: "payload too large" };
    }
  }

  if (!rawText.trim()) {
    if (options.allowEmpty) {
      return { ok: true, data: {} };
    }
    return { ok: false, status: 400, error: "invalid json" };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, status: 400, error: "invalid json" };
  }
}
