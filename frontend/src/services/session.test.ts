import axios, { AxiosError } from 'axios';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { REFRESH_TOKEN_STORAGE_KEY, TOKEN_STORAGE_KEY } from '../config/env';
import { refreshAccessToken } from './authService';
import { clearSession, IDLE_LIMIT_MS, idleTimeLeft, recordActivity, renewIfDue, storeTokens } from './session';

vi.mock('./authService', () => ({ refreshAccessToken: vi.fn() }));

const MINUTE = 60 * 1000;
const token = (minutes: number, id = '') => {
  const iat = Math.floor(Date.now() / 1000);
  return `x.${btoa(JSON.stringify({ iat, exp: iat + minutes * 60, id }))}.x`;
};
const httpError = (status: number) => new AxiosError('failed', undefined, undefined, undefined, { status } as never);

let clock = new Date('2026-01-01T10:00:00Z').getTime();

beforeEach(() => {
  // Each test starts later than the previous one, so the retry delay never carries over
  clock += 24 * 60 * MINUTE;
  vi.useFakeTimers({ now: clock });
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('idle time', () => {
  it('starts again with each activity', () => {
    recordActivity(true);
    vi.advanceTimersByTime(29 * MINUTE);
    expect(idleTimeLeft()).toBe(MINUTE);
    recordActivity();
    expect(idleTimeLeft()).toBe(IDLE_LIMIT_MS);
  });
});

describe('renewal', () => {
  it('renews once the token is past half its life', async () => {
    storeTokens({ access_token: token(30), refresh_token: token(30) });
    vi.mocked(refreshAccessToken).mockImplementation(async () => ({ access_token: token(30, 'new'), refresh_token: token(30, 'new') }));

    vi.advanceTimersByTime(14 * MINUTE);
    expect(await renewIfDue()).toBe('not-due');
    vi.advanceTimersByTime(MINUTE);
    expect(await renewIfDue()).toBe('renewed');
    expect(await renewIfDue()).toBe('not-due');
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
  });

  it('follows the refresh token when it lasts less than the access token', async () => {
    storeTokens({ access_token: token(60), refresh_token: token(10) });
    vi.mocked(refreshAccessToken).mockResolvedValue({ access_token: token(60) });
    vi.advanceTimersByTime(5 * MINUTE);
    expect(await renewIfDue()).toBe('renewed');
  });

  it('tells a rejected session from a network problem, and waits before trying again', async () => {
    storeTokens({ access_token: token(30), refresh_token: token(30) });
    vi.advanceTimersByTime(20 * MINUTE);

    vi.mocked(refreshAccessToken).mockRejectedValue(new AxiosError('Network Error'));
    expect(await renewIfDue()).toBe('unavailable');
    expect(await renewIfDue()).toBe('not-due');

    vi.advanceTimersByTime(MINUTE);
    vi.mocked(refreshAccessToken).mockRejectedValue(httpError(400));
    expect(await renewIfDue()).toBe('ended');
  });

  it('does not bring back a session closed while the request was on its way', async () => {
    storeTokens({ access_token: token(30), refresh_token: token(30) });
    vi.advanceTimersByTime(20 * MINUTE);
    vi.mocked(refreshAccessToken).mockImplementation(async () => { clearSession(); return { access_token: token(30) }; });
    expect(await renewIfDue()).toBe('ended');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });
});

describe('API requests', () => {
  const send = async (url: string) => {
    let sent: InternalAxiosRequestConfig | undefined;
    const adapter: AxiosAdapter = async config => { sent = config; return { data: null, status: 200, statusText: '', headers: {}, config }; };
    await axios.get(url, { adapter, headers: { Authorization: 'Bearer from-login' } });
    return sent!.headers.get('Authorization');
  };

  it('carry the current token instead of the one from login', async () => {
    const current = token(30, 'current');
    storeTokens({ access_token: current, refresh_token: token(30) });
    expect(await send('/v1/api/transactions')).toBe(`Bearer ${current}`);
    expect(await send('https://other.example/x')).toBe('Bearer from-login');
  });

  it('renew an expired token first, only once for simultaneous requests', async () => {
    storeTokens({ access_token: token(5), refresh_token: token(30) });
    vi.advanceTimersByTime(6 * MINUTE);
    const fresh = token(5, 'fresh');
    vi.mocked(refreshAccessToken).mockResolvedValue({ access_token: fresh });

    expect(await Promise.all([send('/v1/api/a'), send('/v1/api/b')])).toEqual([`Bearer ${fresh}`, `Bearer ${fresh}`]);
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY)).toBeTruthy();
  });
});
