import { AppError } from "./errors";

interface RateLimitBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateLimitBucket>();

export interface RateLimitRule {
  windowMs: number;
  maxRequests: number;
}

export const RATE_LIMITS = {
  loginIp: { windowMs: 15 * 60 * 1000, maxRequests: 25 },
  loginAccount: { windowMs: 15 * 60 * 1000, maxRequests: 10 },
  payment: { windowMs: 60 * 1000, maxRequests: 30 },
  exportData: { windowMs: 5 * 60 * 1000, maxRequests: 10 },
  importData: { windowMs: 10 * 60 * 1000, maxRequests: 5 },
  restoreData: { windowMs: 10 * 60 * 1000, maxRequests: 5 },
  aiAssistant: { windowMs: 60 * 1000, maxRequests: 15 },
} as const;

export function enforceRateLimit(key: string, rule: RateLimitRule): void {
  const now = Date.now();
  const cutoff = now - rule.windowMs;
  const existing = buckets.get(key) ?? { timestamps: [] };
  const active = existing.timestamps.filter((t) => t > cutoff);

  if (active.length >= rule.maxRequests) {
    throw new AppError(
      "RATE_LIMITED",
      "Too many requests. Please wait before trying again.",
      429
    );
  }

  active.push(now);
  buckets.set(key, { timestamps: active });
}

export function resetRateLimitsForTests(): void {
  buckets.clear();
}
