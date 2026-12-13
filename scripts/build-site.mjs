import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'dist');
const generatedCss = path.join(root, 'tailwind.generated.css');
const SUPABASE_SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';
const MAX_SUPABASE_SDK_BYTES = 2 * 1024 * 1024;

if (!fs.existsSync(generatedCss)) {
  throw new Error('Tailwind CSS was not generated. Run the Tailwind CLI before copying the site.');
}

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

const excluded = new Set(['.git', '.github', '.wrangler', 'node_modules', 'dist', 'coverage']);

for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (excluded.has(entry.name)) continue;
  fs.cpSync(path.join(root, entry.name), path.join(output, entry.name), { recursive: true, force: true });
}

// Fetch the exact version-pinned browser SDK during the trusted build.
const sdkResponse = await fetch(SUPABASE_SDK_URL, {
  method: 'GET',
  headers: { Accept: 'application/javascript' },
  redirect: 'error',
  signal: AbortSignal.timeout(15_000)
});

const sdkContentType = sdkResponse.headers.get('content-type') || '';
if (!sdkResponse.ok || !sdkContentType.toLowerCase().includes('javascript')) {
  throw new Error('Pinned Supabase SDK download failed validation.');
}

const sdkReader = sdkResponse.body?.getReader();
if (!sdkReader) throw new Error('Pinned Supabase SDK response had no readable body.');

const sdkChunks = [];
let sdkTotalBytes = 0;
while (true) {
  const { done, value } = await sdkReader.read();
  if (done) break;
  sdkTotalBytes += value.byteLength;
  if (sdkTotalBytes > MAX_SUPABASE_SDK_BYTES) {
    try { await sdkReader.cancel(); } catch { /* Discard oversized response. */ }
    throw new Error('Pinned Supabase SDK exceeded the build size limit.');
  }
  sdkChunks.push(value);
}

const sdkBytes = new Uint8Array(sdkTotalBytes);
let sdkOffset = 0;
for (const chunk of sdkChunks) {
  sdkBytes.set(chunk, sdkOffset);
  sdkOffset += chunk.byteLength;
}

const sdkText = new TextDecoder().decode(sdkBytes);
if (!sdkText.includes('createClient') || !sdkText.includes('supabase')) {
  throw new Error('Pinned Supabase SDK did not contain the expected browser client.');
}

// Publish into dist for the configured build output, and the repository root
// for Pages projects configured to serve the repository root directly.
const vendorOutput = path.join(output, 'vendor');
fs.mkdirSync(vendorOutput, { recursive: true });
fs.writeFileSync(path.join(vendorOutput, 'supabase-sdk.js'), sdkBytes);

const rootVendorOutput = path.join(root, 'vendor');
fs.mkdirSync(rootVendorOutput, { recursive: true });
fs.writeFileSync(path.join(rootVendorOutput, 'supabase-sdk.js'), sdkBytes);

console.log(`GROnote production site prepared in ./dist (Supabase SDK: ${sdkTotalBytes} bytes)`);
