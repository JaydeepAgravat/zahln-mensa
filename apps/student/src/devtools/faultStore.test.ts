import { createApi } from '@mensa/api';
import { createFaultMiddleware, createFaultSettings, parseFaultSpec } from '@mensa/api/faults';
import { createFakeFetch, json } from '@mensa/api/testing';
import { describe, expect, it, vi } from 'vitest';
import { createFaultStore } from './faultStore';

/** A store with every fault off, on the pay POST. */
function emptyStore() {
  return createFaultStore({ settings: createFaultSettings(), target: 'pay' });
}

describe('createFaultStore', () => {
  it('starts from the spec it is given (the cold start from EXPO_PUBLIC_FAULTS)', () => {
    const store = createFaultStore(parseFaultSpec('on=paymentRead,loseAfter=once'));
    expect(store.read()).toEqual({
      settings: { ...createFaultSettings(), loseAfter: 'once' },
      target: 'paymentRead',
    });
  });

  it('copies the initial settings, so the caller’s object stays theirs', () => {
    const initial = createFaultSettings();
    const store = createFaultStore({ settings: initial, target: 'pay' });
    store.set({ drop: 'always' });
    expect(initial.drop).toBe('off');
  });

  it('set changes the SAME settings object in place, then tells every subscriber', () => {
    const store = emptyStore();
    const live = store.settings;
    const first = vi.fn();
    const second = vi.fn();
    store.subscribe(first);
    store.subscribe(second);

    store.set({ failBefore: 'always', latencyMs: 1500 });

    expect(store.settings).toBe(live);
    expect(live).toEqual({ ...createFaultSettings(), failBefore: 'always', latencyMs: 1500 });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('set changes the target without touching the switches', () => {
    const store = emptyStore();
    store.set({ duplicate: 'always' });
    store.set({ target: 'refund' });
    expect(store.read()).toEqual({
      settings: { ...createFaultSettings(), duplicate: 'always' },
      target: 'refund',
    });
    // The target is not a fault switch, so it never lands in the middleware's object.
    expect(store.settings).not.toHaveProperty('target');
  });

  it('read hands out a copy: changing it does not change the faults', () => {
    const store = emptyStore();
    const state = store.read();
    state.settings.drop = 'always';
    expect(store.settings.drop).toBe('off');
  });

  it('reset turns every fault off and the target back to the default, in place', () => {
    const store = createFaultStore(parseFaultSpec('on=all,latencyMs=5000,drop=always'), 'order');
    const live = store.settings;
    const listener = vi.fn();
    store.subscribe(listener);

    store.reset();

    expect(store.settings).toBe(live);
    expect(store.read()).toEqual({ settings: createFaultSettings(), target: 'order' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('stops telling a listener once it unsubscribes', () => {
    const store = emptyStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    store.set({ drop: 'once' });
    expect(listener).not.toHaveBeenCalled();
  });

  it('a once fault that the middleware fires shows as off on the next read', async () => {
    const store = emptyStore();
    const fake = createFakeFetch(json(200, { minAppVersion: '1.0.0', paymentsEnabled: true }));
    const api = createApi({
      baseUrl: 'https://api.test',
      candidateId: 'c_test',
      appVersion: '1.0.0',
      getToken: () => null,
      fetch: fake.fetch,
    });
    // Exactly what installDevFaults does: the middleware gets the store's live object.
    api.raw.use(createFaultMiddleware(store.settings, { baseUrl: 'https://api.test' }));
    store.set({ failBefore: 'once' });

    const first = await api.call((signal) => api.raw.GET('/config', { signal }));

    // The middleware fired it (503, nothing sent) and switched it off inside the same object,
    // without telling the store: read() still sees it, because it reads that object.
    expect(first).toMatchObject({ ok: false, failure: { problem: { code: 'unavailable' } } });
    expect(fake.requests).toHaveLength(0);
    expect(store.read().settings.failBefore).toBe('off');
  });
});
