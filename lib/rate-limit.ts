// lib/rate-limit.ts
import { headers } from 'next/headers';

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  message?: string;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

// Module-level store for single-instance / dev / warm runtime reuse
const rateLimitStore = new Map<string, RateLimitEntry>();
let lastCleanupAt = Date.now();
const CLEANUP_INTERVAL_MS = 60 * 1000;

function cleanupExpiredEntries(now: number) {
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
  lastCleanupAt = now;

  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
}

export async function getClientIp(): Promise<string> {
  try {
    const hdrs = await headers();
    const forwardedFor = hdrs.get('x-forwarded-for');
    if (forwardedFor) {
      const firstIp = forwardedFor.split(',')[0]?.trim();
      if (firstIp) return firstIp;
    }

    const realIp = hdrs.get('x-real-ip')?.trim();
    if (realIp) return realIp;

    const cfIp = hdrs.get('cf-connecting-ip')?.trim();
    if (cfIp) return cfIp;
  } catch {
    // Fallback when called outside a request header context
  }

  return 'unknown-ip';
}

export function checkRateLimit(
  key: string,
  config: RateLimitConfig
): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  cleanupExpiredEntries(now);

  const existing = rateLimitStore.get(key);

  if (!existing || existing.resetAt <= now) {
    const resetAt = now + config.windowMs;
    rateLimitStore.set(key, { count: 1, resetAt });
    return {
      allowed: true,
      remaining: Math.max(0, config.maxRequests - 1),
      resetAt,
    };
  }

  if (existing.count >= config.maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetAt: existing.resetAt,
    };
  }

  existing.count += 1;
  rateLimitStore.set(key, existing);

  return {
    allowed: true,
    remaining: Math.max(0, config.maxRequests - existing.count),
    resetAt: existing.resetAt,
  };
}

export async function enforceRateLimit(
  namespace: string,
  identifier: string,
  config: RateLimitConfig
): Promise<void> {
  const cleanId = (identifier || 'anonymous').trim().toLowerCase();
  const key = `${namespace}:${cleanId}`;
  const result = checkRateLimit(key, config);

  if (!result.allowed) {
    const retryAfterSec = Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000));
    throw new Error(
      config.message ||
        `Too many requests. Please try again in ${retryAfterSec} second${retryAfterSec === 1 ? '' : 's'}.`
    );
  }
}

export const RATE_LIMITS = {
  register: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 5,
    message: 'Too many registration attempts. Please try again in a few minutes.',
  },
  passwordResetRequest: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 5,
    message: 'Too many password reset requests. Please try again in a few minutes.',
  },
  passwordResetConfirm: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 10,
    message: 'Too many reset attempts. Please try again in a few minutes.',
  },
  createLog: {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 60,
    message: 'You are creating logs too quickly. Please slow down a moment.',
  },
  createCategory: {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 20,
    message: 'Too many categories created in a short time. Please wait a moment.',
  },
  createPreset: {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 30,
    message: 'Too many presets created in a short time. Please wait a moment.',
  },
  createSavedView: {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 30,
    message: 'Too many saved views created in a short time. Please wait a moment.',
  },
} as const; 