const MAX_REQUEST_BYTES = 10 * 1024 * 1024;
const DEFAULT_READ_TIMEOUT_MS = 10_000;
const MAX_READ_TIMEOUT_MS = 30_000;

/**
 * Read a request body with a streaming byte cap and a hard wall-clock limit.
 * Content-Length is checked early but never trusted as the only size control.
 */
export async function readLimitedRequestBody(request, maxBytes, timeoutMs = DEFAULT_READ_TIMEOUT_MS) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_REQUEST_BYTES) {
    throw new TypeError("Invalid request body size limit");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_READ_TIMEOUT_MS) {
    throw new TypeError("Invalid request body read timeout");
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength && !/^\d+$/.test(contentLength)) {
    return { error: "Invalid request length", status: 400 };
  }
  if (contentLength && Number(contentLength) > maxBytes) {
    return { error: "Request is too large", status: 413 };
  }

  const reader = request.body?.getReader();
  if (!reader) return { rawBody: "" };

  const timedOut = Symbol("request-body-timeout");
  let timeoutId;
  const timeout = new Promise(resolve => {
    timeoutId = setTimeout(() => resolve(timedOut), timeoutMs);
  });
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const result = await Promise.race([reader.read(), timeout]);
      if (result === timedOut) {
        void reader.cancel().catch(() => {});
        return { error: "Request body read timed out", status: 408 };
      }
      if (result.done) break;
      totalBytes += result.value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return { error: "Request is too large", status: 413 };
      }
      chunks.push(result.value);
    }
  } finally {
    clearTimeout(timeoutId);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { rawBody: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { error: "Invalid request encoding", status: 400 };
  }
}
