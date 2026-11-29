import { createApp } from './app.mjs';

const { PORT = '8080', HOST = '127.0.0.1', CATALOG_MODE = 'cached', APP_VERSION = 'dev', HOSTNAME = 'local' } = process.env;
const { server, drain } = createApp({ mode: CATALOG_MODE, version: APP_VERSION, pod: HOSTNAME });
const log = (event, details = {}) => console.log(JSON.stringify({ time: new Date().toISOString(), event, ...details }));

server.once('error', (error) => {
  log('server_error', { code: error.code, message: error.message });
  process.exitCode = 1;
});
server.listen(Number(PORT), HOST, () => log('listening', { address: server.address(), version: APP_VERSION }));

function shutdown(signal) {
  drain();
  log('shutdown', { signal });
  server.close((error) => { if (error) process.exitCode = 1; });
  setTimeout(() => server.closeAllConnections(), 5000).unref();
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => shutdown(signal));
