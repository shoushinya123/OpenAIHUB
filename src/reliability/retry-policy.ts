/**
 * Copyright 2026 shoushinya
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * 错误分类与重试策略
 *
 * 错误分类：
 *   RATE_LIMITED  - HTTP 429 / "rate limit" 文本 → 指数退避 + jitter
 *   SERVER_ERROR  - HTTP 5xx / 网络超时         → 立即切换渠道
 *   CLIENT_ERROR  - HTTP 4xx（非 429）           → 不重试
 *   STREAM_BREAK  - 流式中断                     → 不重试
 *   UNKNOWN       - 其他                        → 切换渠道（兜底）
 */

export type ErrorClass = "RATE_LIMITED" | "SERVER_ERROR" | "CLIENT_ERROR" | "STREAM_BREAK" | "UNKNOWN";

export type RetryBehavior = "backoff_same_channel" | "switch_channel" | "no_retry";

export interface RetryClassification {
  errorClass: ErrorClass;
  retryBehavior: RetryBehavior;
  httpStatus?: number;
  retryAfterMs?: number;
}

export interface RetryPolicyConfig {
  maxAttemptsOnRateLimit?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

const DEFAULT_CONFIG: Required<RetryPolicyConfig> = {
  maxAttemptsOnRateLimit: 3,
  baseDelayMs: 1_000,
  maxDelayMs: 30_000,
};

function extractHttpStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || !error) return undefined;
  const e = error as Record<string, any>;
  const candidates = [e.status, e.statusCode, e.code, e.response?.status, e.response?.statusCode];
  for (const v of candidates) {
    const n = Number(v);
    if (n >= 100 && n < 600) return n;
  }
  return undefined;
}

function extractRetryAfterMs(error: unknown): number | undefined {
  if (typeof error !== "object" || !error) return undefined;
  const e = error as Record<string, any>;
  const header = e.response?.headers?.["retry-after"] || e.headers?.["retry-after"] || e.retryAfter;
  if (!header) return undefined;
  const seconds = Number(header);
  if (!isNaN(seconds) && seconds > 0) return seconds * 1_000;
  try {
    const ms = new Date(header).getTime() - Date.now();
    if (ms > 0) return ms;
  } catch {}
  return undefined;
}

function hasRateLimitSignal(error: unknown): boolean {
  const msg = String((error as any)?.message || (error as any)?.error?.message || "").toLowerCase();
  return (
    msg.includes("rate limit") || msg.includes("too many requests") ||
    msg.includes("quota exceeded") || msg.includes("ratelimit") || msg.includes("rate_limit")
  );
}

function isNetworkError(error: unknown): boolean {
  const msg = String((error as any)?.message || "").toLowerCase();
  const code = String((error as any)?.code || "").toUpperCase();
  return (
    code === "ECONNREFUSED" || code === "ECONNRESET" || code === "ETIMEDOUT" ||
    code === "ENOTFOUND" || msg.includes("network error") || msg.includes("timeout") ||
    msg.includes("connection refused") || msg.includes("socket hang up") || msg.includes("fetch failed")
  );
}

export function classifyError(error: unknown, streamHasYielded = false): RetryClassification {
  if (streamHasYielded) return { errorClass: "STREAM_BREAK", retryBehavior: "no_retry" };

  const status = extractHttpStatus(error);
  const retryAfterMs = extractRetryAfterMs(error);

  if (status === 429 || hasRateLimitSignal(error)) {
    return { errorClass: "RATE_LIMITED", retryBehavior: "backoff_same_channel", httpStatus: status, retryAfterMs };
  }

  if (status !== undefined && status >= 500 && status < 600) {
    return { errorClass: "SERVER_ERROR", retryBehavior: "switch_channel", httpStatus: status };
  }

  if (status !== undefined && status >= 400 && status < 500) {
    return { errorClass: "CLIENT_ERROR", retryBehavior: "no_retry", httpStatus: status };
  }

  if (isNetworkError(error)) return { errorClass: "SERVER_ERROR", retryBehavior: "switch_channel" };

  return { errorClass: "UNKNOWN", retryBehavior: "switch_channel" };
}

export function computeBackoffMs(attempt: number, retryAfterMs: number | undefined, config: RetryPolicyConfig = {}): number {
  const { baseDelayMs, maxDelayMs } = { ...DEFAULT_CONFIG, ...config };
  if (retryAfterMs && retryAfterMs > 0) return Math.min(retryAfterMs, maxDelayMs);
  const exponential = baseDelayMs * Math.pow(2, attempt);
  const clamped = Math.min(exponential, maxDelayMs);
  const jitter = 0.5 + Math.random() * 0.5;
  return Math.round(clamped * jitter);
}

export function waitForRetry(classification: RetryClassification, attempt: number, config?: RetryPolicyConfig): Promise<void> {
  const ms = computeBackoffMs(attempt, classification.retryAfterMs, config);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function shouldRetryOnRateLimit(attempt: number, config: RetryPolicyConfig = {}): boolean {
  const max = config.maxAttemptsOnRateLimit ?? DEFAULT_CONFIG.maxAttemptsOnRateLimit;
  return attempt < max;
}

export function describeError(rc: RetryClassification): string {
  const parts = [`class=${rc.errorClass}`, `behavior=${rc.retryBehavior}`];
  if (rc.httpStatus) parts.push(`status=${rc.httpStatus}`);
  if (rc.retryAfterMs) parts.push(`retry-after=${rc.retryAfterMs}ms`);
  return parts.join(" ");
}
