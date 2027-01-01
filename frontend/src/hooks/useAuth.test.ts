import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { REFRESH_TOKEN_STORAGE_KEY, TOKEN_STORAGE_KEY } from '../config/env';
import { endKeycloakSession, handlePkceCallback, isKeycloakUp, refreshAccessToken, startPkceLogin } from '../services/authService';
import { recordActivity, storeTokens } from '../services/session';
import { useAuth } from './useAuth';

vi.mock('../services/authService', () => ({
  handlePkceCallback: vi.fn(), refreshAccessToken: vi.fn(), endKeycloakSession: vi.fn(), startPkceLogin: vi.fn(), isKeycloakUp: vi.fn(),
}));

const MINUTE = 60 * 1000;
const token = () => {
  const iat = Math.floor(Date.now() / 1000);
  return `x.${btoa(JSON.stringify({ iat, exp: iat + 30 * 60 }))}.x`;
};
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const isLoggedIn = () => localStorage.getItem(TOKEN_STORAGE_KEY) != null;

let clock = new Date('2026-01-01T10:00:00Z').getTime();

beforeEach(() => {
  clock += 24 * 60 * MINUTE;
  vi.useFakeTimers({ now: clock });
  // jsdom reports the reload that follows a logout as not implemented
  vi.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  vi.mocked(handlePkceCallback).mockResolvedValue({ completed: false, accessToken: null, error: null });
  vi.mocked(refreshAccessToken).mockImplementation(async () => ({ access_token: token(), refresh_token: token() }));
  vi.mocked(endKeycloakSession).mockResolvedValue();
  storeTokens({ access_token: token(), refresh_token: token() });
  recordActivity(true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useAuth', () => {
  it('does not leave for the login page until Keycloak answers', async () => {
    vi.mocked(startPkceLogin).mockReset().mockResolvedValue();
    vi.mocked(isKeycloakUp).mockResolvedValue(false);
    localStorage.clear();
    const { result } = renderHook(() => useAuth());

    await act(async () => { void result.current.login(); });
    expect(result.current.waitingForKeycloak).toBe(true);
    await wait(MINUTE);
    expect(startPkceLogin).not.toHaveBeenCalled();

    vi.mocked(isKeycloakUp).mockResolvedValue(true);
    await wait(3000);
    expect(startPkceLogin).toHaveBeenCalledTimes(1);
    expect(result.current.waitingForKeycloak).toBe(false);
  });

  it('keeps the session for as long as the app is used, without changing the token screens depend on', async () => {
    const { result } = renderHook(() => useAuth());
    const initial = result.current.accessToken;

    for (let i = 0; i < 12; i++) {
      await wait(10 * MINUTE);
      fireEvent.pointerMove(window);
    }

    expect(result.current.showSessionWarning).toBe(false);
    expect(result.current.accessToken).toBe(initial);
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).not.toBe(initial);
    expect(vi.mocked(refreshAccessToken).mock.calls.length).toBeGreaterThanOrEqual(7);
  });

  it('warns after 29 minutes without use and closes the Keycloak session after 30', async () => {
    const { result } = renderHook(() => useAuth());

    await wait(28.9 * MINUTE);
    expect(result.current.showSessionWarning).toBe(false);
    await wait(0.1 * MINUTE);
    expect(result.current.showSessionWarning).toBe(true);
    expect(result.current.secondsLeft).toBe(60);

    const refreshToken = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
    await wait(MINUTE);
    expect(isLoggedIn()).toBe(false);
    expect(result.current.accessToken).toBe('');
    expect(endKeycloakSession).toHaveBeenCalledExactlyOnceWith(refreshToken);
  });

  it('needs the button, not just moving the mouse, once the warning is shown', async () => {
    const { result } = renderHook(() => useAuth());
    await wait(29.5 * MINUTE);
    fireEvent.pointerMove(window);
    expect(result.current.showSessionWarning).toBe(true);

    act(() => result.current.keepSession());
    await wait(28 * MINUTE);
    expect(result.current.showSessionWarning).toBe(false);
    expect(isLoggedIn()).toBe(true);
  });

  it('hides the warning when the app is used in another tab', async () => {
    const { result } = renderHook(() => useAuth());
    await wait(29.5 * MINUTE);
    recordActivity(true);
    await wait(1000);
    expect(result.current.showSessionWarning).toBe(false);
  });

  it('does not revive an expired session when the computer wakes up', async () => {
    renderHook(() => useAuth());
    vi.setSystemTime(Date.now() + 120 * MINUTE);
    await act(async () => { fireEvent.pointerMove(window); });
    expect(isLoggedIn()).toBe(false);
  });

  it('logs out when Keycloak ends the session', async () => {
    renderHook(() => useAuth());
    const { AxiosError } = await import('axios');
    vi.mocked(refreshAccessToken).mockRejectedValue(new AxiosError('x', undefined, undefined, undefined, { status: 400 } as never));
    await wait(16 * MINUTE);
    expect(isLoggedIn()).toBe(false);
  });
});
