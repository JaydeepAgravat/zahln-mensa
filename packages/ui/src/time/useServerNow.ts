// Server time in ms, updated once a second, for screens that change with time (the student's
// checking phases). Server time, like the countdown: the pay reducer's checkingSince is server
// time too.
//
// Shared by both Expo apps, so the clock is passed in: each app has its own server clock (the
// one its API client feeds from every answer's Date header), and this package must not import
// an app.
import type { ServerClock } from '@mensa/domain';
import { useEffect, useState } from 'react';

export function useServerNow(clock: Pick<ServerClock, 'now'>): number {
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    // Ticks only while the screen that uses it is mounted; cleared when it goes away.
    const id = setInterval(() => setNow(clock.now()), 1000);
    return () => clearInterval(id);
  }, [clock]);
  return now;
}
