import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';

const catalog = {
  items: Array.from({ length: 250 }, (_, index) => ({
    id: index + 1,
    name: 'Reference produit ' + (index + 1),
    category: ['network', 'storage', 'compute'][index % 3],
    priceCents: 990 + index * 7,
  })),
};
const routes = new Set(['/v1/catalog', '/healthz', '/readyz', '/version', '/metrics']);
const buckets = [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.15, 0.25, 0.5, 1, 2];

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

export function createApp({ mode = 'cached', version = 'dev', pod = 'local' } = {}) {
  let ready = true;
  const stats = new Map();
  const cached = Buffer.from(JSON.stringify(catalog));
  const etag = 'W/"' + createHash('sha256').update(cached).digest('hex') + '"';

  function record(route, status, seconds) {
    const key = 'route="' + route + '",status="' + status + '"';
    if (!stats.has(key)) {
      stats.set(key, { count: 0, sum: 0, buckets: buckets.map(() => 0) });
    }
    const entry = stats.get(key);
    entry.count++;
    entry.sum += seconds;
    for (const [index, bound] of buckets.entries()) {
      if (seconds <= bound) entry.buckets[index]++;
    }
  }

  function metrics() {
    const cpu = process.cpuUsage();
    const lines = [
      '# HELP process_cpu_seconds_total User and system CPU time in seconds.',
      '# TYPE process_cpu_seconds_total counter',
      'process_cpu_seconds_total ' + (cpu.user + cpu.system) / 1_000_000,
      '# HELP relay_http_requests_total HTTP responses finished.',
      '# TYPE relay_http_requests_total counter',
    ];
    for (const [key, entry] of stats) {
      lines.push('relay_http_requests_total{' + key + '} ' + entry.count);
    }
    lines.push(
      '# HELP relay_http_request_duration_seconds Time to finish an HTTP response.',
      '# TYPE relay_http_request_duration_seconds histogram',
    );
    for (const [key, entry] of stats) {
      for (const [index, bound] of buckets.entries()) {
        lines.push('relay_http_request_duration_seconds_bucket{' + key + ',le="' + bound + '"} ' + entry.buckets[index]);
      }
      lines.push(
        'relay_http_request_duration_seconds_bucket{' + key + ',le="+Inf"} ' + entry.count,
        'relay_http_request_duration_seconds_sum{' + key + '} ' + entry.sum,
        'relay_http_request_duration_seconds_count{' + key + '} ' + entry.count,
      );
    }
    return lines.join('\n') + '\n';
  }

  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
    const start = performance.now();
    const path = request.url.split('?')[0];
    const route = routes.has(path) ? path : 'other';
    if (route !== '/metrics') {
      response.once('finish', () => record(route, response.statusCode, (performance.now() - start) / 1000));
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      return json(response, 405, { error: 'method_not_allowed' });
    }

    switch (route) {
      case '/healthz':
        return json(response, 200, { status: 'ok' });
      case '/readyz':
        return json(response, ready ? 200 : 503, { status: ready ? 'ready' : 'draining' });
      case '/version':
        return json(response, 200, { version, pod });
      case '/metrics':
        response.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
        return response.end(metrics());
      case '/v1/catalog': {
        const headers = { 'Cache-Control': 'public, max-age=60', ETag: etag };
        const conditions = (request.headers['if-none-match'] ?? '').split(/,\s*/);
        if (conditions.some((value) => value === '*' || value.replace(/^W\//, '') === etag.slice(2))) {
          response.writeHead(304, headers);
          return response.end();
        }
        const body = mode === 'baseline' ? Buffer.from(JSON.stringify(catalog)) : cached;
        response.writeHead(200, {
          ...headers,
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': body.length,
        });
        return response.end(body);
      }
      default:
        return json(response, 404, { error: 'not_found' });
    }
  });

  return { server, drain: () => { ready = false; } };
}
