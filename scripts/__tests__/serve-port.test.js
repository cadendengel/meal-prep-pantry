import { spawn } from 'node:child_process';
import http from 'node:http';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, afterEach } from 'vitest';

// Lives here because vitest.config.js excludes e2e/**.
const SERVE = fileURLToPath(new URL('../../e2e/serve.js', import.meta.url));

let servers = [];

afterEach(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  servers = [];
});

// Stands in for another app: it answers, but with a 404.
function hold(host, port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => res.writeHead(404).end());
    server.once('error', reject);
    server.listen(port, host, () => {
      servers.push(server);
      resolve(server.address().port);
    });
  });
}

function runServe(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVE], {
      env: { ...process.env, E2E_PORT: String(port) },
      timeout: 20000,
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output }));
  });
}

describe('serve:qa on a port another process holds', () => {
  it.each([
    { where: '127.0.0.1', hosts: ['127.0.0.1'] },
    { where: '::1', hosts: ['::1'] },
    { where: 'both', hosts: ['127.0.0.1', '::1'] },
  ])(
    'exits with only the port message when held on $where',
    async ({ hosts }) => {
      let port = 0;
      for (const host of hosts) port = await hold(host, port);

      const { code, output } = await runServe(port);

      expect(code).toBe(1);
      // The whole output: no "app is up" line and nothing from Vite.
      expect(output.trim()).toBe(
        `[serve] port ${port} is already in use. Stop the process listening on it, or set E2E_PORT to a free port.`
      );
    },
    30000
  );
});
