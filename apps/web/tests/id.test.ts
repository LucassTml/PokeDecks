import { afterEach, describe, expect, it, vi } from 'vitest';
import { novoId } from '../lib/id';

const FORMATO = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('novoId', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('usa o UUID do navegador quando existe', () => {
    expect(novoId()).toMatch(FORMATO);
  });
  it('funciona sem crypto.randomUUID, como em http na rede local', () => {
    const original = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: <T extends ArrayBufferView>(a: T) => original.getRandomValues(a) });
    const ids = new Set(Array.from({ length: 200 }, novoId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(FORMATO);
  });
});
