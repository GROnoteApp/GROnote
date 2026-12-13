const MAX_SECRET_BYTES = 1024;
const encoder = new TextEncoder();

/**
 * Verify a dedicated cron bearer secret without comparing secret strings
 * directly. Both values are hashed from fixed-width buffers, then every
 * digest byte is compared before the result is returned.
 */
export async function isCronBearerAuthorized(request, secret) {
  const expected = encoder.encode(secret);
  if (expected.length < 32 || expected.length > MAX_SECRET_BYTES) return false;

  const authorization = request.headers.get("Authorization") || "";
  const prefix = "Bearer ";
  const suppliedValue = authorization.startsWith(prefix)
    ? authorization.slice(prefix.length)
    : "";
  const supplied = encoder.encode(suppliedValue);
  const suppliedBuffer = new Uint8Array(MAX_SECRET_BYTES);
  const expectedBuffer = new Uint8Array(MAX_SECRET_BYTES);
  suppliedBuffer.set(supplied.subarray(0, MAX_SECRET_BYTES));
  expectedBuffer.set(expected);

  const [expectedDigest, suppliedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", expectedBuffer),
    crypto.subtle.digest("SHA-256", suppliedBuffer)
  ]);
  const expectedBytes = new Uint8Array(expectedDigest);
  const suppliedBytes = new Uint8Array(suppliedDigest);
  let difference = expected.length ^ supplied.length;
  for (let index = 0; index < expectedBytes.length; index++) {
    difference |= expectedBytes[index] ^ suppliedBytes[index];
  }
  return difference === 0;
}
