const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';
const MAX_SDK_BYTES = 2 * 1024 * 1024;
const SDK_FETCH_TIMEOUT_MS = 10_000;

const unavailableResponse = () => new Response('Supabase SDK temporarily unavailable', {
  status: 502,
  headers: {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff'
  }
});

const responseHeaders = {
  'Cache-Control': 'public, max-age=86400, s-maxage=604800, immutable',
  'Content-Type': 'application/javascript; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin'
};

export async function onRequest({ request }) {
  if (request.method !== 'GET') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { ...responseHeaders, Allow: 'GET' }
    });
  }

  let failureStage = 'upstream-fetch';
  try {
    const upstream = await fetch(SDK_URL, {
      method: 'GET',
      headers: { Accept: 'application/javascript' },
      // Fail closed on redirects instead of following a CDN-controlled destination.
      redirect: 'error',
      signal: AbortSignal.timeout(SDK_FETCH_TIMEOUT_MS),
      cf: { cacheTtl: 86400, cacheEverything: true }
    });

    failureStage = 'upstream-validation';
    const contentType = upstream.headers.get('Content-Type') || '';

    // The destination is a fixed, version-pinned URL and redirects are rejected.
    // Do not inspect Response.url: edge runtimes may leave it empty even on success.
    if (!upstream.ok || !contentType.toLowerCase().includes('javascript')) {
      console.error('Supabase SDK proxy rejected upstream response', {
        stage: failureStage,
        reason: !upstream.ok ? 'upstream-status' : 'content-type'
      });
      return unavailableResponse();
    }

    // Reject an oversized declared body before reading it, then enforce the same
    // limit while streaming in case the upstream omits or misstates Content-Length.
    const contentLengthHeader = upstream.headers.get('Content-Length');
    if (contentLengthHeader !== null) {
      const contentLength = Number(contentLengthHeader);
      if (!Number.isSafeInteger(contentLength) || contentLength < 0 || contentLength > MAX_SDK_BYTES) {
        console.error('Supabase SDK proxy rejected upstream response', { stage: failureStage, reason: 'declared-size' });
        return unavailableResponse();
      }
    }

    failureStage = 'upstream-body-read';
    const reader = upstream.body?.getReader();
    if (!reader) {
      console.error('Supabase SDK proxy rejected upstream response', { stage: failureStage, reason: 'missing-body' });
      return unavailableResponse();
    }

    const chunks = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_SDK_BYTES) {
          try { await reader.cancel(); } catch { /* The response is already being discarded. */ }
          console.error('Supabase SDK proxy rejected upstream response', { stage: failureStage, reason: 'stream-size' });
          return unavailableResponse();
        }
        chunks.push(value);
      }
    } catch (error) {
      try { await reader.cancel(); } catch { /* The response is already being discarded. */ }
      console.error('Supabase SDK proxy failed', {
        stage: failureStage,
        errorName: error instanceof Error ? error.name : 'UnknownError'
      });
      return unavailableResponse();
    }

    failureStage = 'response-build';
    const sdkBytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      sdkBytes.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return new Response(sdkBytes, {
      status: 200,
      headers: responseHeaders
    });
  } catch (error) {
    // Log only the failure stage and error class; never expose upstream details to clients.
    console.error('Supabase SDK proxy failed', {
      stage: failureStage,
      errorName: error instanceof Error ? error.name : 'UnknownError'
    });
    return unavailableResponse();
  }
}
