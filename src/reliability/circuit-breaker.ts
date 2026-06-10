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
 * 熔断状态机 (Circuit Breaker)
 *
 * 以 scope = `${channelId}:${model}` 为粒度。
 * Redis（可选）用于跨进程共享状态；无 Redis 时降级到进程内 Map。
 *
 * 阈值（可配置）：
 *  - failureThreshold: 时间窗内失败次数达此值 → open（默认 5）
 *  - failureWindowMs: 计数时间窗（默认 60s）
 *  - openDurationMs: open 持续时长后进入 half_open（默认 30s）
 *  - halfOpenSuccessRequired: half_open 成功次数恢复门槛（默认 1）
 */

import { getRedisProvider, getDatabaseProvider } from "../infrastructure/index";

export type BreakerState = "closed" | "open" | "half_open";

export interface BreakerConfig {
  failureThreshold?: number;
  failureWindowMs?: number;
  openDurationMs?: number;
  halfOpenSuccessRequired?: number;
}

const DEFAULT_CONFIG: Required<BreakerConfig> = {
  failureThreshold: 5,
  failureWindowMs: 60_000,
  openDurationMs: 30_000,
  halfOpenSuccessRequired: 1,
};

// ─── 进程内 fallback ────────────────────────────────────────────────────────

interface LocalBreakerEntry {
  state: BreakerState;
  failures: number[];
  openedAt: number | null;
  halfOpenSuccesses: number;
}

const _localStates = new Map<string, LocalBreakerEntry>();

function getLocalEntry(scope: string): LocalBreakerEntry {
  if (!_localStates.has(scope)) {
    _localStates.set(scope, { state: "closed", failures: [], openedAt: null, halfOpenSuccesses: 0 });
  }
  return _localStates.get(scope)!;
}

// ─── Redis helpers ──────────────────────────────────────────────────────────

function rk(scope: string, suffix: string) { return `apihub:breaker:${scope}:${suffix}`; }

async function getRedisState(scope: string, redis: any): Promise<{ state: BreakerState; openedAt: number | null }> {
  try {
    const raw = await redis.get(rk(scope, "state"));
    if (!raw) return { state: "closed", openedAt: null };
    const parsed = JSON.parse(raw);
    return { state: (parsed.state as BreakerState) || "closed", openedAt: parsed.openedAt ?? null };
  } catch { return { state: "closed", openedAt: null }; }
}

async function setRedisState(scope: string, state: BreakerState, openedAt: number | null, ttlMs: number, redis: any) {
  try { await redis.set(rk(scope, "state"), JSON.stringify({ state, openedAt }), "PX", ttlMs); } catch {}
}

async function incrRedisFailures(scope: string, windowMs: number, redis: any): Promise<number> {
  try {
    const key = rk(scope, "failures");
    const now = Date.now();
    const windowSec = Math.ceil(windowMs / 1000);
    const script = `
      local key = KEYS[1]
      local now = tonumber(ARGV[1])
      local window = tonumber(ARGV[2])
      redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
      redis.call('ZADD', key, now, now .. ':' .. math.random(1,99999))
      redis.call('EXPIRE', key, ARGV[3])
      return redis.call('ZCARD', key)
    `;
    return Number(await redis.eval(script, 1, key, now, windowMs, windowSec));
  } catch { return 0; }
}

async function clearRedisFailures(scope: string, redis: any) { try { await redis.del(rk(scope, "failures")); } catch {} }

async function incrRedisHalfOpenSuccess(scope: string, redis: any): Promise<number> {
  try {
    const key = rk(scope, "half_open_ok");
    const count = await redis.incr(key);
    await redis.expire(key, 300);
    return count;
  } catch { return 1; }
}

async function clearRedisHalfOpenSuccess(scope: string, redis: any) { try { await redis.del(rk(scope, "half_open_ok")); } catch {} }

// ─── DB 持久化（可选）────────────────────────────────────────────────────────

async function persistBreakerEvent(scope: string, fromState: string, toState: string, reason: string) {
  try {
    const db = getDatabaseProvider();
    const safeScope = scope.slice(0, 255);
    await db.execute(
      `INSERT INTO api_hub_breaker_events (scope, from_state, to_state, reason, created_at) VALUES ('${safeScope}', '${fromState}', '${toState}', '${reason.slice(0, 500)}', now())`
    );
  } catch { /* silent */ }
}

// ─── 公共 API ───────────────────────────────────────────────────────────────

export interface BreakerCheckInput {
  scope: string;
  channelId?: string;
  model?: string;
  config?: BreakerConfig;
}

export type BreakerCheckOutput =
  | { allowed: true; state: BreakerState }
  | { allowed: false; state: "open"; reason: string };

export async function breakerCheck(input: BreakerCheckInput): Promise<BreakerCheckOutput> {
  const { scope } = input;
  const cfg = { ...DEFAULT_CONFIG, ...(input.config || {}) };

  const redisProvider = getRedisProvider();
  const redis = await redisProvider.getClient();

  if (redis) {
    const { state, openedAt } = await getRedisState(scope, redis);

    if (state === "open") {
      const elapsed = openedAt ? Date.now() - openedAt : cfg.openDurationMs + 1;
      if (elapsed >= cfg.openDurationMs) {
        await setRedisState(scope, "half_open", openedAt, cfg.openDurationMs * 2, redis);
        void persistBreakerEvent(scope, "open", "half_open", "Open duration elapsed, probing");
        return { allowed: true, state: "half_open" };
      }
      return { allowed: false, state: "open", reason: `Circuit breaker OPEN for scope "${scope}"` };
    }

    if (state === "half_open") return { allowed: true, state: "half_open" };
    return { allowed: true, state: "closed" };
  }

  // 进程内模式
  const entry = getLocalEntry(scope);
  const now = Date.now();

  if (entry.state === "open") {
    const elapsed = entry.openedAt ? now - entry.openedAt : cfg.openDurationMs + 1;
    if (elapsed >= cfg.openDurationMs) {
      entry.state = "half_open";
      entry.halfOpenSuccesses = 0;
      void persistBreakerEvent(scope, "open", "half_open", "Open duration elapsed, probing");
    } else {
      return { allowed: false, state: "open", reason: `Circuit breaker OPEN for scope "${scope}"` };
    }
  }

  return { allowed: true, state: entry.state };
}

export async function breakerSuccess(input: BreakerCheckInput): Promise<void> {
  const { scope } = input;
  const cfg = { ...DEFAULT_CONFIG, ...(input.config || {}) };

  const redisProvider = getRedisProvider();
  const redis = await redisProvider.getClient();

  if (redis) {
    const { state } = await getRedisState(scope, redis);
    if (state === "half_open") {
      const count = await incrRedisHalfOpenSuccess(scope, redis);
      if (count >= cfg.halfOpenSuccessRequired) {
        await setRedisState(scope, "closed", null, cfg.failureWindowMs * 10, redis);
        await clearRedisFailures(scope, redis);
        await clearRedisHalfOpenSuccess(scope, redis);
        void persistBreakerEvent(scope, "half_open", "closed", `${count} probe(s) succeeded`);
      }
    }
    return;
  }

  const entry = getLocalEntry(scope);
  if (entry.state === "half_open") {
    entry.halfOpenSuccesses += 1;
    if (entry.halfOpenSuccesses >= cfg.halfOpenSuccessRequired) {
      entry.state = "closed";
      entry.failures = [];
      entry.openedAt = null;
      entry.halfOpenSuccesses = 0;
      void persistBreakerEvent(scope, "half_open", "closed", "Probe succeeded, recovering");
    }
  }
}

export async function breakerFailure(input: BreakerCheckInput): Promise<void> {
  const { scope } = input;
  const cfg = { ...DEFAULT_CONFIG, ...(input.config || {}) };

  const redisProvider = getRedisProvider();
  const redis = await redisProvider.getClient();

  if (redis) {
    const { state } = await getRedisState(scope, redis);
    if (state === "open") return;

    if (state === "half_open") {
      const openedAt = Date.now();
      await setRedisState(scope, "open", openedAt, cfg.openDurationMs * 2, redis);
      await clearRedisHalfOpenSuccess(scope, redis);
      void persistBreakerEvent(scope, "half_open", "open", "Probe failed, returning to open");
      return;
    }

    const failureCount = await incrRedisFailures(scope, cfg.failureWindowMs, redis);
    if (failureCount >= cfg.failureThreshold) {
      const openedAt = Date.now();
      await setRedisState(scope, "open", openedAt, cfg.openDurationMs * 2, redis);
      await clearRedisFailures(scope, redis);
      void persistBreakerEvent(scope, "closed", "open", `Failure threshold reached (${failureCount}/${cfg.failureThreshold})`);
    }
    return;
  }

  const entry = getLocalEntry(scope);
  const now = Date.now();

  if (entry.state === "open") return;

  if (entry.state === "half_open") {
    entry.state = "open";
    entry.openedAt = now;
    entry.halfOpenSuccesses = 0;
    void persistBreakerEvent(scope, "half_open", "open", "Probe failed, returning to open");
    return;
  }

  entry.failures = entry.failures.filter((t) => now - t < cfg.failureWindowMs);
  entry.failures.push(now);

  if (entry.failures.length >= cfg.failureThreshold) {
    entry.state = "open";
    entry.openedAt = now;
    entry.failures = [];
    void persistBreakerEvent(scope, "closed", "open", `Failure threshold reached (${cfg.failureThreshold})`);
  }
}
