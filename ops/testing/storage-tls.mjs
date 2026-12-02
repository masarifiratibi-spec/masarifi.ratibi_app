// Testing-only TLS entrypoint. The storage implementation is unchanged.
import { createServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { createStorageServer } from './service.mjs';

const storage = createStorageServer({
  root: '/data',
  secret: (await readFile('/run/secrets/storage-key', 'utf8')).trim(),
  publicOrigin: 'https://api.testing.masarifiratibi.com',
  release: process.env.MASARIFI_RELEASE_VERSION,
  origins: ['https://admin.testing.masarifiratibi.com'],
});
const server = createServer({
  key: await readFile('/run/secrets/storage.key'),
  cert: await readFile('/run/secrets/storage.crt'),
  minVersion: 'TLSv1.2',
}, (request, response) => storage.emit('request', request, response));
server.requestTimeout = 60_000;
server.headersTimeout = 15_000;
server.maxHeadersCount = 40;
server.listen(443, '0.0.0.0');
process.once('SIGTERM', () => {
  server.close();
  setTimeout(() => process.exit(1), 30_000).unref();
});
