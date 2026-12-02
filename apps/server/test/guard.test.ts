import { describe, expect, it } from 'vitest';
import { createGuard, type GuardInput } from '../src/guard.ts';

const guard = createGuard({ port: 4400 });
const base: GuardInput = { host: '127.0.0.1:4400', origin: undefined, method: 'GET', contentType: undefined, isUpgrade: false };

describe('guard', () => {
  it('accepts a loopback GET without Origin (MCP client)', () => {
    expect(guard(base)).toEqual({ ok: true });
    expect(guard({ ...base, host: 'localhost:4400' })).toEqual({ ok: true });
  });

  it.each([undefined, 'evil.example:4400', '127.0.0.1:80', '127.0.0.1', '0.0.0.0:4400', '[::1]:4400'])(
    'refuses Host %j with 421',
    (host) => {
      expect(guard({ ...base, host })).toMatchObject({ ok: false, status: 421 });
    },
  );

  it.each(['http://evil.example', 'null', 'http://127.0.0.1:5173', 'https://127.0.0.1:4400'])(
    'refuses Origin %j with 403',
    (origin) => {
      expect(guard({ ...base, origin })).toMatchObject({ ok: false, status: 403 });
    },
  );

  it('accepts the app origin', () => {
    expect(guard({ ...base, origin: 'http://127.0.0.1:4400' })).toEqual({ ok: true });
  });

  it('accepts a dev origin only when configured', () => {
    const dev = createGuard({ port: 4400, extraOrigins: ['http://127.0.0.1:5173'] });
    expect(dev({ ...base, origin: 'http://127.0.0.1:5173' })).toEqual({ ok: true });
  });

  it('requires an Origin for WebSocket upgrades', () => {
    expect(guard({ ...base, isUpgrade: true })).toMatchObject({ ok: false, status: 403 });
    expect(guard({ ...base, isUpgrade: true, origin: 'http://localhost:4400' })).toEqual({ ok: true });
  });

  it('requires JSON for state-changing requests', () => {
    expect(guard({ ...base, method: 'POST' })).toMatchObject({ ok: false, status: 415 });
    expect(guard({ ...base, method: 'POST', contentType: 'text/plain' })).toMatchObject({ ok: false, status: 415 });
    expect(guard({ ...base, method: 'POST', contentType: 'application/json; charset=utf-8' })).toEqual({ ok: true });
    expect(guard({ ...base, method: 'POST', contentType: 'image/jpeg' })).toEqual({ ok: true });
    expect(guard({ ...base, method: 'POST', contentType: 'multipart/form-data' })).toMatchObject({ ok: false, status: 415 });
  });
});
