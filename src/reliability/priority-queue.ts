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
 * SLA 优先级队列 — 按 token tier 分级调度。
 *
 * 三级队列：vip（最高） > normal > batch（最低）
 * Redis（可选）用于跨进程共享队列；无 Redis 时进程内 FIFO。
 */

import { getRedisProvider } from "../infrastructure/index";

const REDIS_KEY_PREFIX = "aihub:queue:";

export const TIER_ORDER: Record<string, number> = {
  vip: 0,
  normal: 1,
  batch: 2,
};

export interface QueueEntry {
  requestId: string;
  tokenTier: string;
  priority: number;
  enqueuedAt: number;
}

/**
 * 从 token 的 meta / scopes 推断 tier。
 * 默认返回 "normal"。
 */
export function resolveTokenTier(tokenMeta?: Record<string, any>): string {
  if (!tokenMeta) return "normal";
  if (tokenMeta.tier && TIER_ORDER[tokenMeta.tier] !== undefined) return tokenMeta.tier;
  if (tokenMeta.plan === "enterprise") return "vip";
  if (tokenMeta.plan === "free") return "batch";
  return "normal";
}

export async function enqueue(entry: QueueEntry): Promise<void> {
  const redisProvider = getRedisProvider();
  const redis = await redisProvider.getClient();

  if (redis) {
    const tier = entry.tokenTier || "normal";
    const key = `${REDIS_KEY_PREFIX}${tier}`;
    try {
      const score = entry.priority * 1e12 + (Date.now() % 1e12);
      await redis.zadd(key, score, JSON.stringify(entry));
      await redis.expire(key, 300);
    } catch {}
  }
}

export async function getQueueStats(): Promise<Record<string, number>> {
  const redisProvider = getRedisProvider();
  const redis = await redisProvider.getClient();

  const stats: Record<string, number> = { vip: 0, normal: 0, batch: 0 };

  if (redis) {
    for (const tier of Object.keys(stats)) {
      try {
        stats[tier] = await redis.zcard(`${REDIS_KEY_PREFIX}${tier}`);
      } catch {}
    }
  }

  return stats;
}
