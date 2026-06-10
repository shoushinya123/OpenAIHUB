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
 * OpenAIHUB — 统一 AI 接口网关
 *
 * 核心能力：
 *  - 多供应商适配（16+ AI 供应商）
 *  - 虚拟模型路由 + 负载均衡
 *  - 熔断保护 + 幂等保证
 *  - OpenAI 兼容输入校验
 *  - PostgreSQL Drizzle ORM Schema
 */

// ─── Providers ───────────────────────────────────────────────────────────────
export {
  ProviderAdapterFactory,
  findProvider,
  isTemperatureDeprecated,
  PROVIDERS,
  extractCachedTokens,
} from "./providers/index";
export type {
  ProviderAdapter,
  StreamUsage,
  ProviderType,
  ProviderConfig,
  ProviderTestResult,
} from "./providers/index";

// ─── Reliability ────────────────────────────────────────────────────────────
export {
  breakerCheck,
  breakerSuccess,
  breakerFailure,
  checkIdempotency,
  commitIdempotencyResponse,
  rollbackIdempotencyLock,
  hashRequestBody,
  classifyError,
  computeBackoffMs,
  waitForRetry,
  shouldRetryOnRateLimit,
  describeError,
  enqueue,
  getQueueStats,
  resolveTokenTier,
  TIER_ORDER,
} from "./reliability/index";
export type {
  BreakerState,
  BreakerConfig,
  BreakerCheckInput,
  BreakerCheckOutput,
  IdempotencyResult,
  ErrorClass,
  RetryBehavior,
  RetryClassification,
  RetryPolicyConfig,
  QueueEntry,
} from "./reliability/index";

// ─── Validation ─────────────────────────────────────────────────────────────
export {
  chatCompletionSchema,
  responsesSchema,
  embeddingsSchema,
  imageGenerationSchema,
  audioTranscriptionSchema,
  moderationSchema,
  validateBody,
  validateAudioFile,
  validationErrorResponse,
  checkBodySize,
  MAX_JSON_BODY_SIZE,
  MAX_MULTIPART_BODY_SIZE,
} from "./validation/input";
export type {
  ValidationResult,
  ValidationErrorResult,
} from "./validation/input";

// ─── Schema ─────────────────────────────────────────────────────────────────
export {
  apiHubChannels,
  apiHubTokens,
  apiHubLogs,
  apiHubBreakerEvents,
  apiHubBreakerStates,
  apiHubIdempotencyEvents,
  apiHubVirtualModels,
  apiHubAdminAuditLogs,
} from "./schema/index";

// ─── Infrastructure ─────────────────────────────────────────────────────────
export {
  setRedisProvider,
  setDatabaseProvider,
  getRedisProvider,
  getDatabaseProvider,
  EnvRedisProvider,
  NoopDatabaseProvider,
} from "./infrastructure/index";
export type {
  RedisProvider,
  DatabaseProvider,
} from "./infrastructure/index";
