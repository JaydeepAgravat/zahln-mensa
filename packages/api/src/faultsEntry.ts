// The '@mensa/api/faults' entry point (package.json "exports"): everything the dev fault switch
// needs, the middleware and the text form of its settings. A separate entry, never re-exported
// from '@mensa/api', so an app pulls it in only where it imports it on purpose.
export * from './faults';
export * from './faultSpec';
