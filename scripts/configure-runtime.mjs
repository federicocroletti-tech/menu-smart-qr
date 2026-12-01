import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const configuredUrl = process.env.API_BASE_URL?.trim() ?? '';
let apiBaseUrl = '';
if (configuredUrl) {
  const parsedUrl = new URL(
    configuredUrl.includes('://') ? configuredUrl : `https://${configuredUrl}`,
  );
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('API_BASE_URL must use HTTP or HTTPS.');
  }
  apiBaseUrl = parsedUrl.origin;
}
const configuredSupabaseUrl = process.env.SUPABASE_URL?.trim() ?? '';
let supabaseUrl = '';
if (configuredSupabaseUrl) {
  const parsedUrl = new URL(
    configuredSupabaseUrl.includes('://')
      ? configuredSupabaseUrl
      : `https://${configuredSupabaseUrl}`,
  );
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('SUPABASE_URL must use HTTP or HTTPS.');
  }
  supabaseUrl = parsedUrl.origin;
}
const supabasePublishableKey =
  process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
if (
  process.env.ENVIRONMENT?.trim().toLowerCase() === 'production' &&
  (!supabaseUrl || !supabasePublishableKey)
) {
  throw new Error(
    'Production runtime requires SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY. Configure both before deploying.',
  );
}
const enablePwaOffline =
  (process.env.PWA_OFFLINE_ENABLED?.trim().toLowerCase() ?? '') === 'true';
const outputPath = join(
  process.cwd(),
  'dist',
  'menu-smart-qr',
  'browser',
  'runtime-config.js',
);

await writeFile(
  outputPath,
  `window.menuSmartQrRuntime = Object.freeze(${JSON.stringify({
    apiBaseUrl,
    supabaseUrl,
    supabasePublishableKey,
    enablePwaOffline,
  })});\n`,
);
console.log(`Runtime API endpoint configured: ${apiBaseUrl || 'same origin'}`);
