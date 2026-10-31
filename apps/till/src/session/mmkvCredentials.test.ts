import { memoryKeyValue } from '@mensa/ui/storage';
import { describe, expect, it } from 'vitest';
import { mmkvCredentials, USERNAME_KEY } from './mmkvCredentials';

describe('mmkvCredentials', () => {
  it('reads null when nobody is remembered', async () => {
    expect(await mmkvCredentials(() => memoryKeyValue()).getUsername()).toBeNull();
  });

  it('keeps the username under session.username, and nothing else', async () => {
    const storage = memoryKeyValue();
    const credentials = mmkvCredentials(() => storage);

    await credentials.setUsername('cashier-campus-1');

    expect(storage.getString(USERNAME_KEY)).toBe('cashier-campus-1');
    expect(await credentials.getUsername()).toBe('cashier-campus-1');
  });

  it('survives a restart: a new adapter over the same storage reads it back', async () => {
    const storage = memoryKeyValue({ [USERNAME_KEY]: 'cashier-nord-2' });
    expect(await mmkvCredentials(() => storage).getUsername()).toBe('cashier-nord-2');
  });

  it('forgets the username on clear', async () => {
    const storage = memoryKeyValue({ [USERNAME_KEY]: 'cashier-nord-2' });
    const credentials = mmkvCredentials(() => storage);

    await credentials.clear();

    expect(await credentials.getUsername()).toBeNull();
  });

  it('reads the storage on every call, so a storage opened later is used', async () => {
    let storage = memoryKeyValue();
    const credentials = mmkvCredentials(() => storage);
    storage = memoryKeyValue({ [USERNAME_KEY]: 'cashier-campus-3' });

    expect(await credentials.getUsername()).toBe('cashier-campus-3');
  });
});
