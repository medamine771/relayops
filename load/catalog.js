import http from 'k6/http';
import { check } from 'k6';

const origin = __ENV.RELAYOPS_COMPOSE === '1' ? 'http://api:8080' : 'http://127.0.0.1:8080';

export const options = {
  discardResponseBodies: true,
  scenarios: {
    catalog: {
      executor: 'constant-arrival-rate',
      rate: 100,
      timeUnit: '1s',
      duration: '30s',
      preAllocatedVUs: 20,
      maxVUs: 40,
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<150'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    dropped_iterations: ['count==0'],
  },
};

export default function () {
  const response = http.get(origin + '/v1/catalog', { timeout: '2s', redirects: 0 });
  check(response, { 'catalogue : HTTP 200 avec ETag': (res) => res.status === 200 && !!res.headers.Etag });
}
