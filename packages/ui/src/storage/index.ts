// '@mensa/ui/storage': plain TypeScript with no React Native import, so app code AND Vitest tests
// in Node can use it. The apps open the real MMKV file themselves and pass it in.
export { memoryKeyValue, type KeyValueStorage } from './keyValue';
export { LANGUAGE_KEY, readLanguage, saveLanguage } from './language';
