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

export {
  breakerCheck,
  breakerSuccess,
  breakerFailure,
} from "./circuit-breaker";
export type {
  BreakerState,
  BreakerConfig,
  BreakerCheckInput,
  BreakerCheckOutput,
} from "./circuit-breaker";

export {
  checkIdempotency,
  commitIdempotencyResponse,
  rollbackIdempotencyLock,
  hashRequestBody,
} from "./idempotency-guard";
export type { IdempotencyResult } from "./idempotency-guard";

export {
  classifyError,
  computeBackoffMs,
  waitForRetry,
  shouldRetryOnRateLimit,
  describeError,
} from "./retry-policy";
export type {
  ErrorClass,
  RetryBehavior,
  RetryClassification,
  RetryPolicyConfig,
} from "./retry-policy";

export {
  enqueue,
  getQueueStats,
  resolveTokenTier,
  TIER_ORDER,
} from "./priority-queue";
export type { QueueEntry } from "./priority-queue";
