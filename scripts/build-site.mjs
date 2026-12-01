import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'dist');
const generatedCss = path.join(root, 'tailwind.generated.css');

if (!fs.existsSync(generatedCss)) {
  throw new Error('Tailwind CSS was not generated. Run the Tailwind CLI before copying the site.');
}

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

const excluded = new Set([
  '.git',
  '.github',
  '.wrangler',
  'node_modules',
  'dist',
  'coverage'
]);

// Copy each top-level entry separately. Copying the repository root into
// its own dist child causes ERR_FS_CP_EINVAL in Node 22.
for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (excluded.has(entry.name)) continue;

  const source = path.join(root, entry.name);
  const destination = path.join(output, entry.name);

  fs.cpSync(source, destination, {
    recursive: true,
    force: true
  });
}

console.log('GROnote production site prepared in ./dist');
