import axios from 'axios';

import { REFRESH_TOKEN_STORAGE_KEY, TOKEN_STORAGE_KEY } from '../config/env';
import type { KeycloakTokenResponse } from '../types/auth';
import { refreshAccessToken } from './authService';

/** The session ends after this long without using the app, in any tab. */
export const IDLE_LIMIT_MS = 30 * 60 * 1000;
/** How long before that the user is warned. */
export const IDLE_WARNING_MS = 60 * 1000;

const LAST_ACTIVITY_KEY = 'finance_app_last_activity';
const ACTIVITY_WRITE_MS = 5 * 1000;
const RETRY_MS = 15 * 1000;
/** A token this close to expiring is renewed before it is sent. */
const EXPIRY_MARGIN_MS = 30 * 1000;

// Everything lives in localStorage so that all tabs share one session: same tokens, same idle time.

export function storeTokens(tokens: Pick<KeycloakTokenResponse, 'access_token' | 'refresh_token'>): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, tokens.access_token);
  if (tokens.refresh_token) localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, tokens.refresh_token);
}

export function clearSession(): void {
  [TOKEN_STORAGE_KEY, REFRESH_TOKEN_STORAGE_KEY, LAST_ACTIVITY_KEY].forEach(key => localStorage.removeItem(key));
}

export function recordActivity(force = false): void {
  const now = Date.now();
  if (force || now - Number(localStorage.getItem(LAST_ACTIVITY_KEY)) >= ACTIVITY_WRITE_MS) {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
  }
}

/** Time left before the session ends for lack of use. */
export function idleTimeLeft(): number {
  const last = Number(localStorage.getItem(LAST_ACTIVITY_KEY));
  return last ? last + IDLE_LIMIT_MS - Date.now() : IDLE_LIMIT_MS;
}

function readLifetime(token: string | null): { issuedAt: number; expiresAt: number } | null {
  try {
    const base64 = token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { iat, exp } = JSON.parse(atob(base64)) as { iat?: number; exp?: number };
    return iat && exp ? { issuedAt: iat * 1000, expiresAt: exp * 1000 } : null;
  } catch {
    return null;
  }
}

/**
 * Renewing at half life keeps the Keycloak session alive too: it also has an idle limit,
 * which only the refresh requests reset.
 */
function isPastHalfLife(token: string | null): boolean {
  const lifetime = readLifetime(token);
  return lifetime != null && Date.now() >= (lifetime.issuedAt + lifetime.expiresAt) / 2;
}

function expiresWithin(token: string | null, margin: number): boolean {
  const lifetime = readLifetime(token);
  return lifetime != null && lifetime.expiresAt - Date.now() <= margin;
}

export type RenewResult = 'renewed' | 'unavailable' | 'ended';

let pendingRenewal: Promise<RenewResult> | null = null;
let nextAttemptAt = 0;

/** 'ended' means Keycloak no longer accepts the session; 'unavailable' that it could not be reached. */
export function renewSession(): Promise<RenewResult> {
  pendingRenewal ??= requestRenewal().finally(() => { pendingRenewal = null; });
  return pendingRenewal;
}

async function requestRenewal(): Promise<RenewResult> {
  const refreshToken = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
  if (!refreshToken) return 'ended';
  nextAttemptAt = Date.now() + RETRY_MS;
  try {
    const tokens = await refreshAccessToken(refreshToken);
    // The user may have logged out while the request was on its way
    if (!localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY)) return 'ended';
    storeTokens(tokens);
    return 'renewed';
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    return status === 400 || status === 401 ? 'ended' : 'unavailable';
  }
}

/** Renews the session when it is due. Meant to be called often. */
export async function renewIfDue(): Promise<RenewResult | 'not-due'> {
  const accessToken = localStorage.getItem(TOKEN_STORAGE_KEY);
  const refreshToken = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
  if (!refreshToken) return expiresWithin(accessToken, 0) ? 'ended' : 'not-due';
  if (Date.now() < nextAttemptAt || !(isPastHalfLife(accessToken) || isPastHalfLife(refreshToken))) return 'not-due';
  return renewSession();
}

/**
 * Components keep the token they were given at login, because a new one would make every screen
 * reload and lose unsaved edits. Each API request gets the current token here instead.
 */
axios.interceptors.request.use(async config => {
  if (!config.url?.startsWith('/v1/api')) return config;
  if (expiresWithin(localStorage.getItem(TOKEN_STORAGE_KEY), EXPIRY_MARGIN_MS) && localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY)) {
    await renewSession();
  }
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) config.headers.set('Authorization', `Bearer ${token}`);
  return config;
});
