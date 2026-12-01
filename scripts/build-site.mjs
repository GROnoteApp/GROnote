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

const excluded = new Set([
  '.git',
  '.github',
  '.wrangler',
  'node_modules',
  'dist',
  'coverage'
]);

fs.cpSync(root, output, {
  recursive: true,
  filter(source) {
    const relative = path.relative(root, source);
    if (!relative) return true;
    const firstSegment = relative.split(path.sep)[0];
    return !excluded.has(firstSegment);
  }
});

console.log('GROnote production site prepared in ./dist');
