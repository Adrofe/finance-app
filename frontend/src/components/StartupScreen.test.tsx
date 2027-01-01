import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SLOW_MS, useStartup } from '../hooks/useStartup';
import { isServiceUp, type ServiceId } from '../services/statusService';
import { StartupScreen } from './StartupScreen';

vi.mock('../services/statusService', async importOriginal => ({
  ...await importOriginal<typeof import('../services/statusService')>(), isServiceUp: vi.fn(),
}));

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const barWidth = () => parseFloat((screen.getByRole('progressbar').firstChild as HTMLElement).style.width);
let running: Set<ServiceId>;

function App({ enabled = true }: { enabled?: boolean }) {
  const startup = useStartup(enabled);
  return startup.ready ? <p>app</p> : <StartupScreen {...startup} />;
}

beforeEach(() => {
  vi.useFakeTimers();
  running = new Set();
  vi.mocked(isServiceUp).mockReset().mockImplementation(async id => running.has(id));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('waiting for the services', () => {
  it('goes straight in when everything is up', async () => {
    running = new Set(['keycloak', 'banking', 'investments', 'wealth', 'budget']);
    render(<App />);
    await wait(0);
    expect(screen.getByText('app')).toBeTruthy();
    expect(isServiceUp).toHaveBeenCalledTimes(5);
  });

  it('shows what is missing, only moves forward and goes in when the last one answers', async () => {
    running.add('keycloak');
    render(<App />);
    await wait(0);
    expect(screen.getByText('1 de 5 servicios listos')).toBeTruthy();
    const widths = [barWidth()];

    await wait(20_000);
    widths.push(barWidth());
    // One that answered is not asked again, so a later restart does not take the bar back
    running = new Set(['banking', 'investments', 'wealth']);
    await wait(2000);
    widths.push(barWidth());
    expect(screen.getByText('4 de 5 servicios listos')).toBeTruthy();
    expect(screen.getAllByText('Arrancando…')).toHaveLength(1);
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
    expect(widths[2]).toBeLessThan(100);

    running.add('budget');
    await wait(2000);
    expect(screen.getByText('app')).toBeTruthy();
  });

  it('lets the user in when a service takes too long', async () => {
    running = new Set(['keycloak', 'banking', 'investments', 'wealth']);
    render(<App />);
    await wait(SLOW_MS - 1000);
    expect(screen.queryByRole('button')).toBeNull();
    await wait(1000);
    expect(screen.getByText(/dependa de: Presupuestos\./)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar sin esperar' }));
    expect(screen.getByText('app')).toBeTruthy();
    const calls = vi.mocked(isServiceUp).mock.calls.length;
    await wait(10_000);
    expect(isServiceUp).toHaveBeenCalledTimes(calls);
  });

  it('asks nothing before the login', async () => {
    render(<App enabled={false} />);
    await wait(10_000);
    expect(isServiceUp).not.toHaveBeenCalled();
  });
});
