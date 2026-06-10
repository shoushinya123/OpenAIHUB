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
 * OpenAI 兼容 API 输入校验层
 *
 * 为所有外部 API 路由提供 zod schema 校验:
 * - 消息数量/长度上限
 * - 参数类型/范围
 * - 文件大小/MIME 限制
 * - 请求体总大小限制
 */

import { z } from "zod";

// ─── 常量 ────────────────────────────────────────────────────────────────────

const MAX_MESSAGE_CONTENT_LENGTH = 32768;
const MAX_MESSAGES_COUNT = 100;
const MAX_MAX_TOKENS = 128000;
const MAX_IMAGE_PROMPT_LENGTH = 4000;
const MAX_MODERATION_INPUT_LENGTH = 2000;
const MAX_AUDIO_FILE_SIZE = 25 * 1024 * 1024;

const ALLOWED_AUDIO_MIME_TYPES = [
  "audio/mpeg", "audio/mp3", "audio/mp4", "audio/m4a",
  "audio/wav", "audio/x-wav", "audio/webm", "audio/ogg",
  "audio/flac", "audio/x-flac",
] as const;

const ALLOWED_IMAGE_SIZES = ["256x256", "512x512", "1024x1024", "1792x1024", "1024x1792"] as const;
const ALLOWED_IMAGE_RESPONSE_FORMATS = ["url", "b64_json"] as const;
const ALLOWED_EMBEDDING_FORMATS = ["float", "base64"] as const;
const ALLOWED_TRANSCRIPTION_FORMATS = ["json", "text", "srt", "verbose_json", "vtt"] as const;
const ISO_639_PATTERN = /^[a-z]{2,3}(-[A-Z]{2})?$/;

// ─── Schema ──────────────────────────────────────────────────────────────────

const messageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool", "function"]),
  content: z.union([
    z.string().max(MAX_MESSAGE_CONTENT_LENGTH),
    z.array(z.object({
      type: z.enum(["text", "image_url"]),
      text: z.string().optional(),
      image_url: z.object({ url: z.string().max(4096) }).optional(),
    }).passthrough()),
  ]),
  name: z.string().max(64).optional(),
  tool_call_id: z.string().max(128).optional(),
  tool_calls: z.array(z.any()).max(10).optional(),
}).passthrough();

const llmParamsSchema = z.object({
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  max_tokens: z.number().int().min(1).max(MAX_MAX_TOKENS).optional(),
  presence_penalty: z.number().min(-2).max(2).optional(),
  frequency_penalty: z.number().min(-2).max(2).optional(),
  seed: z.number().int().optional(),
  stop: z.union([z.string(), z.array(z.string())]).optional(),
}).passthrough();

/** POST /v1/chat/completions */
export const chatCompletionSchema = z.object({
  model: z.string().min(1).max(128).trim(),
  messages: z.array(messageSchema).min(1).max(MAX_MESSAGES_COUNT),
  stream: z.boolean().optional().default(false),
  stream_options: z.object({ include_usage: z.boolean().optional() }).passthrough().optional(),
}).merge(llmParamsSchema);

/** POST /v1/responses */
export const responsesSchema = z.object({
  model: z.string().min(1).max(128).trim(),
  input: z.union([
    z.string().max(MAX_MESSAGE_CONTENT_LENGTH * 2),
    z.array(messageSchema).min(1).max(MAX_MESSAGES_COUNT),
  ]),
  instructions: z.string().max(MAX_MESSAGE_CONTENT_LENGTH).optional(),
  stream: z.boolean().optional().default(false),
  max_output_tokens: z.number().int().min(1).max(MAX_MAX_TOKENS).optional(),
}).merge(llmParamsSchema.omit({ max_tokens: true }));

/** POST /v1/embeddings */
export const embeddingsSchema = z.object({
  model: z.string().min(1).max(128).trim(),
  input: z.union([
    z.string().min(1).max(MAX_MESSAGE_CONTENT_LENGTH),
    z.array(z.string().min(1).max(MAX_MESSAGE_CONTENT_LENGTH)).min(1).max(256),
  ]),
  encoding_format: z.enum(ALLOWED_EMBEDDING_FORMATS).optional(),
  dimensions: z.number().int().min(1).max(4096).optional(),
  user: z.string().max(256).optional(),
});

/** POST /v1/images/generations */
export const imageGenerationSchema = z.object({
  model: z.string().min(1).max(128).trim(),
  prompt: z.string().min(1).max(MAX_IMAGE_PROMPT_LENGTH),
  n: z.number().int().min(1).max(10).optional().default(1),
  size: z.enum(ALLOWED_IMAGE_SIZES).optional().default("1024x1024"),
  response_format: z.enum(ALLOWED_IMAGE_RESPONSE_FORMATS).optional().default("url"),
  quality: z.enum(["standard", "hd"]).optional(),
  style: z.enum(["vivid", "natural"]).optional(),
  image: z.string().max(10 * 1024 * 1024).optional(),
});

/** POST /v1/audio/transcriptions */
export const audioTranscriptionSchema = z.object({
  model: z.string().min(1).max(128).trim(),
  prompt: z.string().max(MAX_IMAGE_PROMPT_LENGTH).optional(),
  response_format: z.enum(ALLOWED_TRANSCRIPTION_FORMATS).optional(),
  temperature: z.number().min(0).max(1).optional(),
  language: z.string().regex(ISO_639_PATTERN, "Must be ISO 639-1 language code (e.g. 'zh', 'en')").optional(),
});

/** POST /v1/moderations */
export const moderationSchema = z.object({
  input: z.union([
    z.string().min(1).max(MAX_MODERATION_INPUT_LENGTH),
    z.array(z.string().min(1).max(MAX_MODERATION_INPUT_LENGTH)).min(1).max(32),
  ]),
  model: z.string().max(128).trim().optional(),
});

// ─── 校验工具函数 ────────────────────────────────────────────────────────────

export interface ValidationResult<T = unknown> {
  success: true;
  data: T;
}

export interface ValidationErrorResult {
  success: false;
  error: string;
  details?: string[];
}

export function validateBody<T>(schema: z.ZodType<T>, body: unknown): ValidationResult<T> | ValidationErrorResult {
  const result = schema.safeParse(body);
  if (result.success) return { success: true, data: result.data };
  const details = result.error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
    return `${path}: ${issue.message}`;
  });
  return { success: false, error: "Invalid request body", details };
}

export function validateAudioFile(file: unknown): { valid: true; file: File } | { valid: false; error: string } {
  if (!file || typeof file !== "object") return { valid: false, error: "Missing required field: file" };
  const f = file as File;
  if (!(f instanceof File) && typeof (f as any).size !== "number") return { valid: false, error: "file must be a valid File object" };
  if (f.size > MAX_AUDIO_FILE_SIZE) return { valid: false, error: `File size exceeds maximum (${(MAX_AUDIO_FILE_SIZE / 1024 / 1024).toFixed(0)}MB)` };
  const mimeType = f.type || "";
  if (mimeType && !mimeType.startsWith("audio/")) {
    if (!ALLOWED_AUDIO_MIME_TYPES.includes(mimeType as any)) {
      console.warn(`[openaihub] Unusual audio MIME: ${mimeType}, allowing anyway`);
    }
  }
  return { valid: true, file: f };
}

export function validationErrorResponse(result: ValidationErrorResult): { status: number; body: string; headers: Record<string, string> } {
  return {
    status: 400,
    body: JSON.stringify({ error: { message: result.error, type: "invalid_request_error", details: result.details } }),
    headers: { "Content-Type": "application/json" },
  };
}

export function checkBodySize(request: Request, maxSize = 1 * 1024 * 1024): { status: number; body: string } | null {
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const size = parseInt(contentLength, 10);
    if (!isNaN(size) && size > maxSize) {
      return {
        status: 413,
        body: JSON.stringify({ error: { message: `Request body too large (${(size / 1024).toFixed(0)}KB > ${(maxSize / 1024).toFixed(0)}KB max)`, type: "invalid_request_error" } }),
      };
    }
  }
  return null;
}

export const MAX_JSON_BODY_SIZE = 1 * 1024 * 1024;
export const MAX_MULTIPART_BODY_SIZE = 30 * 1024 * 1024;
