import { describe, expect, it } from 'vitest';
import { homeView } from './homeView';

describe('homeView', () => {
  it('shows nothing and scans as usual when paying is allowed', () => {
    expect(homeView('ok')).toEqual({ notice: null, scanTo: '/scan' });
  });

  it('never blocks home while /config is loading or has failed', () => {
    expect(homeView('unknown')).toEqual({ notice: null, scanTo: '/scan' });
  });

  it('warns that payments are paused but keeps scanning open', () => {
    expect(homeView('paymentsDisabled')).toEqual({ notice: 'paused', scanTo: '/scan' });
  });

  it('says an update is required and sends Scan to the update screen', () => {
    expect(homeView('updateRequired')).toEqual({
      notice: 'updateRequired',
      scanTo: '/update-required',
    });
  });
});
