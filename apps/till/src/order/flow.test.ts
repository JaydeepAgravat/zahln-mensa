import { describe, expect, it, vi } from 'vitest';
import { createOrderFlow } from './flow';
import { IDLE } from './intent';

const ringUp = { type: 'RING_UP', items: [{ itemId: 'i', quantity: 1 }], key: 'k1' } as const;

describe('createOrderFlow', () => {
  it('starts idle and runs the reducer on dispatch', () => {
    const flow = createOrderFlow();
    expect(flow.getState()).toBe(IDLE);
    flow.dispatch(ringUp);
    expect(flow.getState()).toEqual({
      kind: 'creating',
      key: 'k1',
      items: ringUp.items,
      attempt: 1,
    });
  });

  it('notifies listeners on a change, and not for an event that changes nothing', () => {
    const flow = createOrderFlow();
    const listener = vi.fn();
    flow.subscribe(listener);
    flow.dispatch(ringUp);
    flow.dispatch(ringUp); // a double tap: ignored by the reducer
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps the same state object until something changes', () => {
    const flow = createOrderFlow();
    flow.dispatch(ringUp);
    const before = flow.getState();
    flow.dispatch({ type: 'NEW_ORDER' });
    expect(flow.getState()).toBe(before);
  });

  it('stops notifying after unsubscribe', () => {
    const flow = createOrderFlow();
    const listener = vi.fn();
    const stop = flow.subscribe(listener);
    stop();
    flow.dispatch(ringUp);
    expect(listener).not.toHaveBeenCalled();
  });

  it('reset goes back to idle', () => {
    const flow = createOrderFlow();
    flow.dispatch(ringUp);
    flow.reset();
    expect(flow.getState()).toBe(IDLE);
  });
});
