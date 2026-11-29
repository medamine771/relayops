import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { Agent, get } from 'node:http';
import { cpus, platform, release } from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const concurrency = 16;
const warmupMs = 1500;
const sampleMs = 4000;

function request(port, agent) {
  return new Promise((resolve) => {
    const start = performance.now();
    const req = get({ hostname: '127.0.0.1', port, path: '/v1/catalog', agent }, (res) => {
      res.on('error', () => resolve(null));
      res.on('end', () => resolve(res.statusCode === 200 ? performance.now() - start : null));
      res.resume();
    });
    req.on('error', () => resolve(null));
    req.setTimeout(2000, () => req.destroy());
  });
}

async function sample(port, agent, duration) {
  const values = [];
  let failures = 0;
  const start = performance.now();
  const deadline = start + duration;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (performance.now() < deadline) {
      const value = await request(port, agent);
      if (value === null) failures++;
      else values.push(value);
    }
  }));
  const seconds = (performance.now() - start) / 1000;
  values.sort((a, b) => a - b);
  return {
    successes: values.length,
    failures,
    reqPerSecond: values.length / seconds,
    p95Ms: values[Math.ceil(values.length * 0.95) - 1] ?? null,
  };
}

async function cpuSeconds(port) {
  const response = await fetch('http://127.0.0.1:' + port + '/metrics', { signal: AbortSignal.timeout(2000) });
  const value = (await response.text()).match(/^process_cpu_seconds_total (\S+)$/m)?.[1];
  if (!response.ok || !Number.isFinite(Number(value))) throw new Error('Métrique CPU manquante.');
  return Number(value);
}

async function run(mode) {
  // Le serveur utilise un processus séparé et un port attribué par l'OS.
  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: root,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', CATALOG_MODE: mode },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  const agent = new Agent({ keepAlive: true, maxSockets: concurrency });
  try {
    const [chunk] = await Promise.race([
      once(child.stdout, 'data'),
      closed.then(() => { throw new Error('Le serveur ne démarre pas.'); }),
    ]);
    const event = JSON.parse(chunk.toString().split('\n')[0]);
    if (event.event !== 'listening') throw new Error(JSON.stringify(event));
    const port = event.address.port;
    if (await request(port, agent) === null) throw new Error('API inaccessible sur 127.0.0.1:' + port);
    const warmup = await sample(port, agent, warmupMs);
    const beforeCpu = await cpuSeconds(port);
    const result = await sample(port, agent, sampleMs);
    const afterCpu = await cpuSeconds(port);
    if (warmup.failures > 0 || result.failures > 0 || result.successes === 0) {
      throw new Error('Mesure invalide : ' + JSON.stringify(result));
    }
    return { mode, ...result, cpuMsPerThousand: (afterCpu - beforeCpu) * 1_000_000 / result.successes };
  } finally {
    agent.destroy();
    child.kill();
    await closed;
  }
}

const runs = [];
for (const mode of ['baseline', 'cached', 'cached', 'baseline', 'baseline', 'cached']) {
  const runResult = await run(mode);
  runs.push(runResult);
  console.log(mode, runResult.reqPerSecond.toFixed(0) + ' req/s, p95 ' + runResult.p95Ms.toFixed(2) + ' ms, CPU/1000 ' + runResult.cpuMsPerThousand.toFixed(1) + ' ms');
}
const evidence = {
  date: new Date().toISOString(),
  node: process.version,
  os: platform() + ' ' + release(),
  cpu: cpus()[0]?.model,
  logicalCpus: cpus().length,
  concurrency,
  warmupMs,
  sampleMs,
  runs,
};
await mkdir(new URL('../reports/', import.meta.url), { recursive: true });
await writeFile(new URL('../reports/benchmark.json', import.meta.url), JSON.stringify(evidence, null, 2) + '\n');
