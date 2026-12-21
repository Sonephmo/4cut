const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const root = path.resolve(__dirname, '..');
require('esbuild').buildSync({
  entryPoints: [path.join(__dirname, 'fal-runtime-entry.mjs')],
  outfile: path.join(root, 'local-kiosk/fal-runtime.bundle.mjs'),
  bundle: true, platform: 'node', format: 'esm', target: 'node24',
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
fs.copyFileSync(path.join(root, 'node_modules/@fal-ai/client/LICENSE'), path.join(root, 'local-kiosk/FAL-CLIENT-LICENSE.txt'));
fs.copyFileSync(path.join(root, 'node_modules/pngjs/LICENSE'), path.join(root, 'local-kiosk/PNGJS-LICENSE.txt'));
const configPath = path.join(root, 'local-kiosk/config.json');
if (!process.argv.includes('--no-config') && !fs.existsSync(configPath)) {
  const env = fs.existsSync(path.join(root, '.env')) ? parseEnv(fs.readFileSync(path.join(root, '.env'), 'utf8')) : {};
  const key = process.env.FAL_KEY || env.FAL_KEY;
  if (key) fs.writeFileSync(configPath, JSON.stringify({ FAL_KEY: key }, null, 2));
}
console.log('Local AI runtime prepared (credentials are not printed).');
