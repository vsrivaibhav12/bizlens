import { describe, it, expect } from 'vitest';
// @ts-ignore plain JS module
import { normalizeServerUrl, pairRequest } from '../src/pairing.js';

describe('server address', () => {
  it.each([
    ['http://127.0.0.1:8080', 'http://127.0.0.1:8080'],
    ['http://127.0.0.1:8080/', 'http://127.0.0.1:8080'],
    ['  localhost:8080 ', 'http://localhost:8080'],
    ['127.0.0.1:8080/api', 'http://127.0.0.1:8080'],
    ['192.168.1.20:8080', 'http://192.168.1.20:8080'],
    ['bizlens.example.com', 'https://bizlens.example.com'],
    ['https://bizlens.example.com/app/#/data', 'https://bizlens.example.com'],
  ])('reads %j as %j', (typed, want) => expect(normalizeServerUrl(typed)).toBe(want));
  it('refuses something that is not an address', () => {
    expect(() => normalizeServerUrl('')).toThrow(/Enter the BizLens address/);
    expect(() => normalizeServerUrl('not an address')).toThrow(/does not look like an address/);
  });
});

describe('pairing request', () => {
  const res = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
  const route = (map: Record<string, any>) => async (url: string) => { const k = Object.keys(map).find((x) => url.endsWith(x)); if (!k) throw new Error('fetch failed'); const v = map[k]; if (v instanceof Error) throw v; return v; };

  it('returns the token on success', async () => {
    const r = await pairRequest('http://s.test', 'ABC234', 'Co', route({ '/api/health': res(200, { ok: true }), '/api/agent/pair': res(200, { token: 'agt_1', companyId: 3 }) }));
    expect(r).toEqual({ token: 'agt_1', companyId: 3 });
  });
  it('says so when nothing answers at the address', async () => {
    await expect(pairRequest('http://s.test', 'ABC234', 'Co', route({}))).rejects.toThrow(/Cannot reach BizLens at http:\/\/s\.test/);
  });
  it('says so when the address answers but is not BizLens', async () => {
    await expect(pairRequest('http://s.test', 'ABC234', 'Co', route({ '/api/health': res(404, {}) }))).rejects.toThrow(/does not look like BizLens/);
  });
  it('tells you to restart an out-of-date server instead of blaming the code', async () => {
    await expect(pairRequest('http://s.test', 'ABC234', 'Co', route({ '/api/health': res(200, { ok: true }), '/api/agent/pair': res(404, { error: 'Not found' }) }))).rejects.toThrow(/out of date.*restart/i);
  });
  it('passes the servers own wording about the code through', async () => {
    await expect(pairRequest('http://s.test', 'ABC234', 'Co', route({ '/api/health': res(200, { ok: true }), '/api/agent/pair': res(400, { error: 'That code has expired. Create a new one in BizLens.' }) }))).rejects.toThrow('That code has expired. Create a new one in BizLens.');
  });
  it('copes with a reply that is not JSON', async () => {
    const bad = { ok: false, status: 502, json: async () => { throw new Error('x'); } };
    await expect(pairRequest('http://s.test', 'ABC234', 'Co', route({ '/api/health': res(200, { ok: true }), '/api/agent/pair': bad }))).rejects.toThrow(/answered 502/);
  });
});
