import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../src/app.mjs';

async function start(t, mode) {
  const { server, drain } = createApp({ mode, version: 'test', pod: 'test-pod' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { url: 'http://127.0.0.1:' + server.address().port, drain };
}

test('catalogue et cache HTTP conservent le même contrat dans les deux modes', async (t) => {
  const baseline = await start(t, 'baseline');
  const cached = await start(t, 'cached');
  const first = await fetch(baseline.url + '/v1/catalog');
  const second = await fetch(cached.url + '/v1/catalog');
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(first.headers.get('etag'), second.headers.get('etag'));
  const content = await first.text();
  assert.equal(content, await second.text());
  assert.equal(JSON.parse(content).items.length, 250);
  const head = await fetch(cached.url + '/v1/catalog', { method: 'HEAD' });
  assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(content));
  assert.equal(await head.text(), '');
  const unchanged = await fetch(cached.url + '/v1/catalog', {
    headers: { 'If-None-Match': '"other", ' + second.headers.get('etag').slice(2) },
  });
  assert.equal(unchanged.status, 304);
  assert.equal(await unchanged.text(), '');
});

test('sondes, version et métriques réagissent aux requêtes', async (t) => {
  const { url, drain } = await start(t);
  assert.equal((await fetch(url + '/readyz')).status, 200);
  assert.deepEqual(await (await fetch(url + '/version')).json(), { version: 'test', pod: 'test-pod' });
  drain();
  assert.equal((await fetch(url + '/readyz')).status, 503);
  assert.equal((await fetch(url + '/healthz')).status, 200);
  assert.equal((await fetch(url + '/unbounded-input?id=12')).status, 404);
  const unsupported = await fetch(url + '/v1/catalog', { method: 'POST' });
  assert.equal(unsupported.status, 405);
  assert.equal(unsupported.headers.get('allow'), 'GET, HEAD');
  const metrics = await (await fetch(url + '/metrics')).text();
  assert.match(metrics, /relay_http_requests_total\{route="other",status="404"\} 1/);
  assert.match(metrics, /relay_http_request_duration_seconds_bucket\{route="\/readyz",status="503",le="\+Inf"\} 1/);
  assert.doesNotMatch(metrics, /unbounded-input/);
});
