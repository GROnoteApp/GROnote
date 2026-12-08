const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0';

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

  try {
    const upstream = await fetch(SDK_URL, {
      method: 'GET',
      headers: { Accept: 'application/javascript' },
      redirect: 'follow',
      cf: { cacheTtl: 86400, cacheEverything: true }
    });

    const finalUrl = new URL(upstream.url);
    const contentType = upstream.headers.get('Content-Type') || '';
    const allowedPath = '/npm/@supabase/supabase-js@2.120.0';

    // jsDelivr serves this UMD entry directly at the package root without a
    // trailing slash. Accept that exact path and files below it, but nothing else.
    if (!upstream.ok ||
        finalUrl.origin !== 'https://cdn.jsdelivr.net' ||
        (finalUrl.pathname !== allowedPath && !finalUrl.pathname.startsWith(allowedPath + '/')) ||
        !contentType.toLowerCase().includes('javascript')) {
      return new Response('Supabase SDK temporarily unavailable', {
        status: 502,
        headers: {
          'Cache-Control': 'no-store',
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    return new Response(upstream.body, {
      status: 200,
      headers: responseHeaders
    });
  } catch {
    return new Response('Supabase SDK temporarily unavailable', {
      status: 502,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }
}
