import manifest from './manifest.json';

const api = new URL(process.env.GUARDLY_BROWSER_API_URL ?? 'http://127.0.0.1:8001/api/v1');
if (api.username || api.password || api.search || api.hash ||
    (api.protocol !== 'https:' && !(api.protocol === 'http:' && api.hostname === '127.0.0.1'))) {
  throw new Error('Use HTTPS, or HTTP with 127.0.0.1 for development.');
}
const output = await Bun.build({
  entrypoints: ['./src/worker.ts', './src/popup.ts'],
  outdir: './dist',
  target: 'browser',
  define: { GUARDLY_API_BASE: JSON.stringify(api.href.replace(/\/+$/, '')) },
});
if (!output.success) throw new AggregateError(output.logs, 'Extension build failed');

await Promise.all([
  Bun.write('dist/manifest.json', JSON.stringify({
    ...manifest,
    host_permissions: [`${api.protocol}//${api.hostname}/*`],
  }, null, 2)),
  Bun.write('dist/popup.html', Bun.file('popup.html')),
]);
