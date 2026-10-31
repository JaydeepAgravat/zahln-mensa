import { describe, expect, it } from 'vitest';
import { memoryKeyValue } from './keyValue';
import { LANGUAGE_KEY, readLanguage, saveLanguage } from './language';

describe('language storage', () => {
  it('reads null when nothing was chosen', () => {
    expect(readLanguage(memoryKeyValue())).toBeNull();
  });

  it('reads back the saved choice', () => {
    const storage = memoryKeyValue();
    saveLanguage(storage, 'de');
    expect(readLanguage(storage)).toBe('de');
    saveLanguage(storage, 'en');
    expect(readLanguage(storage)).toBe('en');
  });

  it.each(['fr', '', 'DE', 'de-DE'])('ignores a stored value we have no texts for: %j', (value) => {
    expect(readLanguage(memoryKeyValue({ [LANGUAGE_KEY]: value }))).toBeNull();
  });
});
