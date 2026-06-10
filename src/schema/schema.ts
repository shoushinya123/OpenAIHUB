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

import { pgTable, varchar, text, integer, boolean, timestamp, jsonb, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ─── API 渠道表 ──────────────────────────────────────────────────────────────

export const apiHubChannels = pgTable(
  "api_hub_channels",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 128 }).notNull(),
    type: varchar("type", { length: 50 }).notNull(),
    baseUrl: varchar("base_url", { length: 500 }).notNull(),
    apiKey: varchar("api_key", { length: 500 }).notNull(),
    models: jsonb("models").notNull().default(sql`'[]'::jsonb`),
    routeModels: jsonb("route_models").notNull().default(sql`'[]'::jsonb`),
    routeEnabled: boolean("route_enabled").notNull().default(true),
    creditsRatio: integer("credits_ratio").notNull().default(1),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    priority: integer("priority").notNull().default(0),
    weight: integer("weight").notNull().default(100),
    usedQuota: integer("used_quota").notNull().default(0),
    totalQuota: integer("total_quota").notNull().default(1000000),
    responseTime: integer("response_time").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => ({
    statusIdx: index("api_hub_channels_status_idx").on(table.status),
    typeIdx: index("api_hub_channels_type_idx").on(table.type),
  })
);

// ─── API 令牌表 ──────────────────────────────────────────────────────────────

export const apiHubTokens = pgTable(
  "api_hub_tokens",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 128 }).notNull(),
    key: varchar("key", { length: 500 }).notNull().unique(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    tenantId: varchar("tenant_id", { length: 64 }),
    projectId: varchar("project_id", { length: 64 }),
    description: text("description"),
    environment: varchar("environment", { length: 32 }).notNull().default("prod"),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    usedQuota: integer("used_quota").notNull().default(0),
    remainingQuota: integer("remaining_quota").notNull().default(100000),
    rateLimit: integer("rate_limit").notNull().default(100),
    models: jsonb("models").notNull().default(sql`'["all"]'::jsonb`),
    scopes: jsonb("scopes").notNull().default(
      sql`'["chat.completions","responses","embeddings","images.generations","audio.transcriptions","moderations","models.read","anthropic.messages"]'::jsonb`
    ),
    ipWhitelist: jsonb("ip_whitelist").notNull().default(sql`'[]'::jsonb`),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastUsed: timestamp("last_used", { withTimezone: true }),
    lastUsedIp: varchar("last_used_ip", { length: 64 }),
    lastUsedUserAgent: text("last_used_user_agent"),
    createdByUserId: varchar("created_by_user_id", { length: 36 }),
    rotatedFromTokenId: varchar("rotated_from_token_id", { length: 36 }),
    creditLimit: integer("credit_limit").notNull().default(0),
    creditUsed: integer("credit_used").notNull().default(0),
    maxTokens: integer("max_tokens").notNull().default(0),
  },
  (table) => ({
    userIdIdx: index("api_hub_tokens_user_id_idx").on(table.userId),
    statusIdx: index("api_hub_tokens_status_idx").on(table.status),
    expiresAtIdx: index("api_hub_tokens_expires_at_idx").on(table.expiresAt),
  })
);

// ─── 调用日志表 ──────────────────────────────────────────────────────────────

export const apiHubLogs = pgTable(
  "api_hub_logs",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tokenId: varchar("token_id", { length: 36 }).notNull(),
    tokenName: varchar("token_name", { length: 128 }),
    channelId: varchar("channel_id", { length: 36 }),
    channelName: varchar("channel_name", { length: 128 }),
    model: varchar("model", { length: 128 }).notNull(),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    cost: integer("cost").notNull().default(0),
    status: varchar("status", { length: 20 }).notNull().default("success"),
    latency: integer("latency").notNull().default(0),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    tokenIdIdx: index("api_hub_logs_token_id_idx").on(table.tokenId),
    channelIdIdx: index("api_hub_logs_channel_id_idx").on(table.channelId),
    statusIdx: index("api_hub_logs_status_idx").on(table.status),
    createdAtIdx: index("api_hub_logs_created_at_idx").on(table.createdAt),
  })
);

// ─── 熔断器事件表 ────────────────────────────────────────────────────────────

export const apiHubBreakerEvents = pgTable(
  "api_hub_breaker_events",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    scope: varchar("scope", { length: 255 }).notNull(),
    channelId: varchar("channel_id", { length: 36 }),
    model: varchar("model", { length: 255 }),
    fromState: varchar("from_state", { length: 20 }).notNull(),
    toState: varchar("to_state", { length: 20 }).notNull(),
    reason: varchar("reason", { length: 500 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    scopeIdx: index("api_hub_breaker_events_scope_idx").on(table.scope),
    createdAtIdx: index("api_hub_breaker_events_created_at_idx").on(table.createdAt),
  })
);

// ─── 熔断器状态表 ────────────────────────────────────────────────────────────

export const apiHubBreakerStates = pgTable(
  "api_hub_breaker_states",
  {
    scope: varchar("scope", { length: 255 }).primaryKey(),
    channelId: varchar("channel_id", { length: 36 }),
    model: varchar("model", { length: 255 }),
    state: varchar("state", { length: 20 }).notNull().default("closed"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  }
);

// ─── 幂等事件表 ──────────────────────────────────────────────────────────────

export const apiHubIdempotencyEvents = pgTable(
  "api_hub_idempotency_events",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(),
    responseStatus: integer("response_status"),
    responseBody: text("response_body"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    keyIdx: index("api_hub_idempotency_key_idx").on(table.idempotencyKey),
  })
);

// ─── 虚拟模型表 ──────────────────────────────────────────────────────────────

export const apiHubVirtualModels = pgTable(
  "api_hub_virtual_models",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 128 }).notNull().unique(),
    members: jsonb("members").notNull().default(sql`'[]'::jsonb`),
    strategy: varchar("strategy", { length: 32 }).notNull().default("weighted"),
    fallbackEnabled: boolean("fallback_enabled").notNull().default(true),
    maxRetries: integer("max_retries").notNull().default(3),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  }
);

// ─── 管理审计日志表 ──────────────────────────────────────────────────────────

export const apiHubAdminAuditLogs = pgTable(
  "api_hub_admin_audit_logs",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    action: varchar("action", { length: 128 }).notNull(),
    resource: varchar("resource", { length: 128 }).notNull(),
    resourceId: varchar("resource_id", { length: 36 }),
    details: jsonb("details").default(sql`'{}'::jsonb`),
    ip: varchar("ip", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    userIdIdx: index("api_hub_audit_user_idx").on(table.userId),
    actionIdx: index("api_hub_audit_action_idx").on(table.action),
  })
);
