import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';

import { REFRESH_TOKEN_STORAGE_KEY, TOKEN_STORAGE_KEY } from '../config/env';
import { endKeycloakSession, handlePkceCallback, isKeycloakUp, startPkceLogin } from '../services/authService';
import { clearSession, IDLE_WARNING_MS, idleTimeLeft, recordActivity, renewIfDue, storeTokens } from '../services/session';
import type { KeycloakErrorResponse } from '../types/auth';

export type UseAuthReturn = {
  /** Token received at login. Requests are sent with the latest one, see services/session.ts. */
  accessToken: string;
  authLoading: boolean;
  authError: string;
  /** The user wants to log in but Keycloak does not answer yet. */
  waitingForKeycloak: boolean;
  login: () => Promise<void>;
  logout: (reason?: string) => void;
  showSessionWarning: boolean;
  secondsLeft: number;
  keepSession: () => void;
};

const CHECK_MS = 1000;
const KEYCLOAK_RETRY_MS = 3000;
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];

export function useAuth(): UseAuthReturn {
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [accessToken, setAccessToken] = useState<string>(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '');
  /** Null while there is no warning on screen. */
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const loggingOut = useRef(false);
  const [waitingForKeycloak, setWaitingForKeycloak] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const login = useCallback(async (): Promise<void> => {
    setAuthError('');
    setAuthLoading(true);

    while (!await isKeycloakUp()) {
      if (!mounted.current) return;
      setWaitingForKeycloak(true);
      await new Promise(resolve => window.setTimeout(resolve, KEYCLOAK_RETRY_MS));
    }
    if (!mounted.current) return;
    setWaitingForKeycloak(false);
    await startPkceLogin();
  }, []);

  const logout = useCallback(async (reason?: string) => {
    if (loggingOut.current) return;
    loggingOut.current = true;

    const refreshToken = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
    clearSession();
    setSecondsLeft(null);
    setAccessToken('');
    setAuthLoading(true);
    if (reason) setAuthError(reason);
    if (refreshToken) await endKeycloakSession(refreshToken);
    // Reload to clear any in-memory state
    window.location.href = '/';
  }, []);

  useEffect(() => {
    let mounted = true;

    const processCallback = async () => {
      setAuthLoading(true);

      try {
        const result = await handlePkceCallback();

        if (!mounted || !result.completed) {
          return;
        }

        if (result.error) {
          setAuthError(`Login error: ${result.error}`);
          return;
        }

        if (result.accessToken) {
          storeTokens({ access_token: result.accessToken, refresh_token: result.refreshToken ?? undefined });
          recordActivity(true);
          setAccessToken(result.accessToken);
        }
      } catch (err) {
        if (axios.isAxiosError<KeycloakErrorResponse>(err)) {
          const details = err.response?.data?.error_description || err.response?.data?.error;
          if (details) {
            setAuthError(`Login error: ${details}`);
            return;
          }
        }

        setAuthError('Could not complete login callback. Please try again.');
      } finally {
        if (mounted) {
          setAuthLoading(false);
        }
      }
    };

    processCallback();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!accessToken) return;

    /** Returns whether the session is still in use, that is, neither ended nor being warned about. */
    const checkIdle = (): boolean => {
      const left = idleTimeLeft();
      if (left <= 0) {
        void logout('Session expired');
        return false;
      }
      const isWarning = left <= IDLE_WARNING_MS;
      setSecondsLeft(isWarning ? Math.ceil(left / 1000) : null);
      return !isWarning;
    };

    const check = async () => {
      if (loggingOut.current) return;
      checkIdle();
      if (loggingOut.current) return;
      if (await renewIfDue() === 'ended') void logout('Session expired');
    };

    // Checking first matters when the computer wakes up: moving the mouse must not revive an expired session.
    // Once the warning is on screen, only its button keeps the session.
    const onActivity = () => {
      if (!loggingOut.current && checkIdle()) recordActivity();
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === TOKEN_STORAGE_KEY && !event.newValue) {
        // Logged out from another tab
        loggingOut.current = true;
        window.location.href = '/';
      }
    };

    void check();
    const timer = window.setInterval(() => void check(), CHECK_MS);
    ACTIVITY_EVENTS.forEach(name => window.addEventListener(name, onActivity, { capture: true, passive: true }));
    window.addEventListener('storage', onStorage);
    return () => {
      window.clearInterval(timer);
      ACTIVITY_EVENTS.forEach(name => window.removeEventListener(name, onActivity, { capture: true }));
      window.removeEventListener('storage', onStorage);
    };
  }, [accessToken, logout]);

  const keepSession = useCallback(() => {
    recordActivity(true);
    setSecondsLeft(null);
  }, []);

  return {
    accessToken,
    authLoading,
    authError,
    waitingForKeycloak,
    login,
    logout,
    showSessionWarning: secondsLeft != null,
    secondsLeft: secondsLeft ?? 0,
    keepSession
  };
}
