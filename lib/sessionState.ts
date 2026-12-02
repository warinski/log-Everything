// lib/sessionState.ts
'use client';

const PREFIX = 'loggerlogger_session_v1';

function buildKey(key: string, userId?: string): string {
  return `${PREFIX}:${userId || 'anon'}:${key}`;
}

export function readSessionState<T>(key: string, fallback: T, userId?: string): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.sessionStorage.getItem(buildKey(key, userId));
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeSessionState<T>(key: string, value: T, userId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(buildKey(key, userId), JSON.stringify(value));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function clearSessionState(key: string, userId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(buildKey(key, userId));
  } catch {
    // Ignore errors
  }
}