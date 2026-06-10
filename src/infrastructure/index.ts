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

import type { Redis } from "ioredis";

/**
 * Redis 配置提供者接口。
 * 开源用户可以注入自己的 Redis 客户端或连接配置。
 */
export interface RedisProvider {
  /** 获取 Redis 客户端实例，返回 null 表示 Redis 不可用 */
  getClient(): Promise<Redis | null>;
}

/**
 * 数据库提供者接口。
 * 用于熔断器/幂等守卫写入持久化事件（可选）。
 */
export interface DatabaseProvider {
  /** 执行原始 SQL */
  execute(sql: string): Promise<void>;
}

/**
 * 从环境变量读取 Redis URL 的默认提供者。
 * 支持 REDIS_URL、UPSTASH_REDIS_REST_URL 环境变量。
 */
export class EnvRedisProvider implements RedisProvider {
  private client: Redis | null = null;
  private initPromise: Promise<Redis | null> | null = null;

  async getClient(): Promise<Redis | null> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const url =
        process.env.REDIS_URL ||
        process.env.UPSTASH_REDIS_REST_URL ||
        "";

      if (!url) return null;

      try {
        const RedisModule = await import("ioredis");
        const RedisCtor = (RedisModule as any).default || RedisModule;
        const client = new RedisCtor(url, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
        });
        await client.connect();
        this.client = client;
        return client;
      } catch (err) {
        console.warn("[OpenAIHUB] Redis connection failed:", (err as Error).message);
        return null;
      }
    })();

    return this.initPromise;
  }
}

/**
 * Noop 数据库提供者（不写持久化事件）。
 * 用于不需要数据库持久化的场景。
 */
export class NoopDatabaseProvider implements DatabaseProvider {
  async execute(_sql: string): Promise<void> {
    // noop
  }
}

// ─── 全局实例 ────────────────────────────────────────────────────────────────

let _redisProvider: RedisProvider = new EnvRedisProvider();
let _dbProvider: DatabaseProvider = new NoopDatabaseProvider();

export function getRedisProvider(): RedisProvider {
  return _redisProvider;
}

export function setRedisProvider(provider: RedisProvider): void {
  _redisProvider = provider;
}

export function getDatabaseProvider(): DatabaseProvider {
  return _dbProvider;
}

export function setDatabaseProvider(provider: DatabaseProvider): void {
  _dbProvider = provider;
}
