const MAX_UPSTREAM_JSON_BYTES = 2 * 1024 * 1024;

/**
 * Read a trusted upstream JSON response with both a content-type check and
 * a hard streaming byte limit. Content-Length is only an early hint; the
 * streamed byte count remains authoritative.
 */
export async function readJsonResponseLimited(response, maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_UPSTREAM_JSON_BYTES) {
    throw new TypeError("Invalid upstream JSON response size limit");
  }

  const contentType = (response.headers.get("content-type") || "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/json" && !contentType.endsWith("+json")) {
    throw new Error("Unexpected upstream response content type");
  }

  const contentLength = response.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maxBytes) {
    await response.body?.cancel();
    throw new Error("Upstream JSON response is too large");
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error("Upstream JSON response body is empty");
  const chunks = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new Error("Upstream JSON response is too large");
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return JSON.parse(text);
}
