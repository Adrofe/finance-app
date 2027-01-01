import { useCallback, useEffect, useState } from 'react';

import { isServiceUp, SERVICES, type ServiceId } from '../services/statusService';

const RETRY_MS = 2000;
/** After this long the user may go in anyway: a service that never starts must not block the others. */
export const SLOW_MS = 60 * 1000;
/** Time in which a service that is starting covers two thirds of what it can fill before answering. */
const TYPICAL_START_MS = 30 * 1000;
/** A service that has not answered fills half of its part at most, so that the bar does not promise too much. */
const MAX_PENDING = 0.5;

export type Startup = {
  ready: boolean;
  services: { id: ServiceId; label: string; up: boolean }[];
  /** From 0 to 1. Services that are up count in full; the rest is estimated from the time waited. */
  progress: number;
  slow: boolean;
  skip: () => void;
};

/** Waits, when the app is loaded, until every service has answered once. */
export function useStartup(enabled: boolean): Startup {
  const [up, setUp] = useState<ReadonlySet<ServiceId>>(new Set());
  const [elapsed, setElapsed] = useState(0);
  const [skipped, setSkipped] = useState(false);

  const ready = skipped || up.size === SERVICES.length;
  const waiting = enabled && !ready;

  useEffect(() => {
    if (!waiting) return;
    let active = true;
    const startedAt = Date.now();
    const timers = new Set<number>();

    const check = async (id: ServiceId) => {
      const isUp = await isServiceUp(id);
      if (!active) return;
      if (isUp) {
        setUp(previous => new Set(previous).add(id));
      } else {
        const timer = window.setTimeout(() => { timers.delete(timer); void check(id); }, RETRY_MS);
        timers.add(timer);
      }
    };

    SERVICES.forEach(({ id }) => void check(id));
    const clock = window.setInterval(() => setElapsed(Date.now() - startedAt), 1000);
    return () => {
      active = false;
      window.clearInterval(clock);
      timers.forEach(timer => window.clearTimeout(timer));
    };
  }, [waiting]);

  const skip = useCallback(() => setSkipped(true), []);
  const pending = MAX_PENDING * (1 - Math.exp(-elapsed / TYPICAL_START_MS));

  return {
    ready,
    services: SERVICES.map(service => ({ ...service, up: up.has(service.id) })),
    progress: (up.size + (SERVICES.length - up.size) * pending) / SERVICES.length,
    slow: elapsed >= SLOW_MS,
    skip
  };
}
