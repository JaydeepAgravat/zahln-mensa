// Server time in ms, updated once a second, for screens that change with time (the checking
// phases). Server time, like the countdown: the reducer's checkingSince is server time too.
import { useEffect, useState } from 'react';
import { serverClock } from '@/api';

export function useServerNow(): number {
  const [now, setNow] = useState(() => serverClock.now());
  useEffect(() => {
    // Ticks only while the screen that uses it is mounted; cleared when it goes away.
    const id = setInterval(() => setNow(serverClock.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}
