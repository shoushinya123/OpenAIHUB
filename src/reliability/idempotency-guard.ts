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
 * 幂等守卫 — 通过 Idempotency-Key 防止重复请求。
 *
 * 流程：
 *  1. checkIdempotency(key) → { newRequest: true } 或 { cached: true, response }
 *  2. 执行实际请求
 *  3. commitIdempotencyResponse(key, status, body)  — 成功时
 *     rollbackIdempotencyLock(key)                    — 失败时
 *
 * Redis（可选）用于跨进程幂等；无 Redis 时使用进程内 LRU Map。
 */

import { getRedisProvider } from "../infrastructure/index";
import { createHash } from "crypto";

const REDIS_KEY_PREFIX = "apihub:idem:";
const LOCK_TTL_SECONDS = 300; // 5min

export interface IdempotencyResult {
  newRequest: boolean;
  cachedBody?: string;
  cachedStatus?: number;
}

/** 进程内 LRU (max 1000 entries) */
const _localCache = new Map<string, { status: number; body: string }>();
const MAX_LOCAL_CACHE = 1000;

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

export function hashRequestBody(body: unknown): string {
  const raw = typeof body === "string" ? body : JSON.stringify(body || {});
  return createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

function pruneLocalCache() {
  while (_localCache.size > MAX_LOCAL_CACHE) {
    const firstKey = _localCache.keys().next().value;
    if (firstKey) _localCache.delete(firstKey);
  }
}

export async function checkIdempotency(key: string): Promise<IdempotencyResult> {
  if (!key) return { newRequest: true };

  const hashedKey = hashKey(key);
  const redisProvider = getRedisProvider();
  const redis = await redisProvider.getClient();

  if (redis) {
    const lockKey = `${REDIS_KEY_PREFIX}lock:${hashedKey}`;
    try {
      // NX 锁：仅首次设置成功
      const acquired = await redis.set(lockKey, "1", "EX", LOCK_TTL_SECONDS, "NX");
      if (acquired) return { newRequest: true };

      // 锁未获取 → 检查是否有缓存响应
      const cachedRaw = await redis.get(`${REDIS_KEY_PREFIX}resp:${hashedKey}`);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        return { newRequest: false, cachedBody: cached.body, cachedStatus: cached.status };
      }
      // 被锁但无缓存 → 可能正在处理中，等待少量时间后重试
      return { newRequest: true };
    } catch {
      return { newRequest: true };
    }
  }

  // 进程内模式
  if (_localCache.has(hashedKey)) {
    const cached = _localCache.get(hashedKey)!;
    return { newRequest: false, cachedBody: cached.body, cachedStatus: cached.status };
  }
  return { newRequest: true };
}

export async function commitIdempotencyResponse(
  key: string,
  status: number,
  body: string,
): Promise<void> {
  if (!key) return;

  const hashedKey = hashKey(key);
  const redisProvider = getRedisProvider();
  const redis = await redisProvider.getClient();

  if (redis) {
    try {
      const cached = JSON.stringify({ status, body });
      await redis.setex(`${REDIS_KEY_PREFIX}resp:${hashedKey}`, LOCK_TTL_SECONDS, cached);
    } catch {}
  } else {
    pruneLocalCache();
    _localCache.set(hashedKey, { status, body });
  }
}

export async function rollbackIdempotencyLock(key: string): Promise<void> {
  if (!key) return;

  const hashedKey = hashKey(key);
  const redisProvider = getRedisProvider();
  const redis = await redisProvider.getClient();

  if (redis) {
    try {
      await redis.del(`${REDIS_KEY_PREFIX}lock:${hashedKey}`);
    } catch {}
  } else {
    _localCache.delete(hashedKey);
  }
}
