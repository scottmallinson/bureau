import { request } from 'node:http';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/server/config.js';
import { isLoopbackHost, serveBureau } from '../src/server/node.js';
import { tempDir } from './helpers.js';

/** A raw request, because fetch does not let a script choose its Host header. */
function get(port: number, host: string, path = '/api/health'): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });
}

describe('isLoopbackHost', () => {
  it('accepts loopback names on any port and refuses everything else', () => {
    expect(isLoopbackHost('127.0.0.1:8787')).toBe(true);
    expect(isLoopbackHost('localhost:5173')).toBe(true);
    expect(isLoopbackHost('[::1]:8787')).toBe(true);
    expect(isLoopbackHost('evil.example:8787')).toBe(false);
    expect(isLoopbackHost('127.0.0.1.evil.example')).toBe(false);
    expect(isLoopbackHost(undefined)).toBe(false);
  });
});

describe('open mode (no sign-in)', () => {
  it('answers loopback names and refuses a rebound domain', async () => {
    const dir = await tempDir();
    const config = loadConfig({ BUREAU_DATA_DIR: dir, HOST: '127.0.0.1', PORT: '0' });
    const server = await serveBureau(config);
    const { port } = server;
    try {
      expect(await get(port, `127.0.0.1:${port}`)).toBe(200);
      expect(await get(port, 'localhost:5173')).toBe(200);
      expect(await get(port, `attacker.example:${port}`)).toBe(421);
    } finally {
      await server.close();
    }
  });
});
