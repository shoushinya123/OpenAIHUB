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

import type { ProviderType, ProviderConfig } from "./types";
import { findProvider } from "./types";

/** 流式调用结束时返回的 token 用量信息 */
export interface StreamUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cached_tokens: number;
}

// ─── 缓存 Token 提取器 ──────────────────────────────────────────────────────

/**
 * 从上游 API 返回的 usage 对象中提取缓存命中 token 数。
 * 支持 OpenAI/Anthropic/DeepSeek/Google/华为/智谱/小米MIMO 等所有主流格式。
 */
export function extractCachedTokens(usage: any): number {
  if (!usage || typeof usage !== "object") return 0;

  const oai = usage.prompt_tokens_details;
  if (oai?.cached_tokens !== undefined) return Number(oai.cached_tokens);
  if (usage.cache_read_input_tokens !== undefined) return Number(usage.cache_read_input_tokens);
  if (usage.prompt_cache_hit_tokens !== undefined) return Number(usage.prompt_cache_hit_tokens);

  const gmeta = usage.usage_metadata;
  if (gmeta) {
    if (gmeta.cached_content_token_count !== undefined) return Number(gmeta.cached_content_token_count);
    if (gmeta.cache_read_input_tokens !== undefined) return Number(gmeta.cache_read_input_tokens);
  }

  return 0;
}

// ─── ProviderAdapter 接口 ────────────────────────────────────────────────────

export interface ProviderAdapter {
  testConnection(apiKey: string, baseUrl?: string): Promise<{ success: boolean; models: string[]; error?: string }>;
  getModels(apiKey: string, baseUrl?: string): Promise<string[]>;
  callChatCompletion(apiKey: string, model: string, messages: any[], baseUrl?: string, options?: any): Promise<any>;
  callChatCompletionStream(apiKey: string, model: string, messages: any[], baseUrl?: string, options?: any): AsyncGenerator<string, StreamUsage | undefined, unknown>;
}

// ─── 内部工具函数 ───────────────────────────────────────────────────────────

const AUTH_HEADER_DEFAULTS: Record<string, { header: string; prefix: string }> = {
  openai: { header: "Authorization", prefix: "Bearer " },
  anthropic: { header: "x-api-key", prefix: "" },
  google: { header: "x-goog-api-key", prefix: "" },
  meta: { header: "Authorization", prefix: "Bearer " },
  zhipu: { header: "Authorization", prefix: "Bearer " },
  moonshot: { header: "Authorization", prefix: "Bearer " },
  deepseek: { header: "Authorization", prefix: "Bearer " },
  minimax: { header: "Authorization", prefix: "Bearer " },
  alibaba: { header: "Authorization", prefix: "Bearer " },
  tencent: { header: "Authorization", prefix: "Bearer " },
  bytedance: { header: "Authorization", prefix: "Bearer " },
  bytedance_coding_plan: { header: "Authorization", prefix: "Bearer " },
  bytedance_doubao: { header: "Authorization", prefix: "Bearer " },
  huawei: { header: "Authorization", prefix: "Bearer " },
  openrouter: { header: "Authorization", prefix: "Bearer " },
  labnana: { header: "Authorization", prefix: "Bearer " },
  xai: { header: "Authorization", prefix: "Bearer " },
  xiaomi_mimo: { header: "Authorization", prefix: "Bearer " },
};

function getAuthHeader(type: ProviderType): { header: string; prefix: string } {
  return AUTH_HEADER_DEFAULTS[type] || { header: "Authorization", prefix: "Bearer " };
}

function buildAuthValue(type: ProviderType, apiKey: string): string {
  const { prefix } = getAuthHeader(type);
  return `${prefix}${apiKey}`;
}

function buildHeaders(type: ProviderType, apiKey: string, extra?: Record<string, string>): Record<string, string> {
  const { header } = getAuthHeader(type);
  return {
    "Content-Type": "application/json",
    [header]: buildAuthValue(type, apiKey),
    ...(extra || {}),
  };
}

/** 通用 OpenAI 兼容 SSE 流解析器 */
async function* parseSSEStream(response: Response): AsyncGenerator<string, StreamUsage | undefined, unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("无法读取响应流");
  const decoder = new TextDecoder();
  let buffer = "";
  let streamUsage: StreamUsage | undefined;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return streamUsage;
      try {
        const parsed = JSON.parse(data);
        const choices = parsed.choices;
        const delta = choices?.[0]?.delta;
        const hasContent = delta && (delta.content !== undefined || delta.reasoning_content !== undefined);
        if (!hasContent && parsed.usage) {
          streamUsage = {
            prompt_tokens: parsed.usage.prompt_tokens ?? 0,
            completion_tokens: parsed.usage.completion_tokens ?? 0,
            total_tokens: parsed.usage.total_tokens ?? 0,
            cached_tokens: extractCachedTokens(parsed.usage),
          };
          continue;
        }
        const content = delta?.content;
        const toolCalls = delta?.tool_calls;
        const reasoningContent = delta?.reasoning_content;
        const thinking = delta?.thinking;
        if (reasoningContent || (thinking && delta?.type === "thinking_delta")) {
          yield JSON.stringify({ type: "reasoning", data: reasoningContent || thinking || "" });
        }
        if (content) yield content;
        else if (toolCalls) {
          yield JSON.stringify({ type: "tool_calls", data: toolCalls });
        }
      } catch { /* ignore parse errors */ }
    }
  }
  return streamUsage;
}

function normalizeOptions(options?: any): Record<string, any> {
  if (!options) return {};
  const result: Record<string, any> = {};
  if (options.temperature !== undefined) result.temperature = options.temperature;
  if (options.maxTokens !== undefined) result.max_tokens = options.maxTokens;
  else if (options.max_tokens !== undefined) result.max_tokens = options.max_tokens;
  else result.max_tokens = 8192;
  if (options.topP !== undefined) result.top_p = options.topP;
  if (options.top_p !== undefined) result.top_p = options.top_p;
  if (options.stop !== undefined) result.stop = options.stop;
  if (options.stop_sequences !== undefined) result.stop_sequences = options.stop_sequences;
  if (options.metadata !== undefined) result.metadata = options.metadata;
  if (options.stream !== undefined) result.stream = options.stream;
  if (options.reasoning_effort !== undefined) result.reasoning_effort = options.reasoning_effort;
  if (options.reasoningEffort !== undefined) result.reasoning_effort = options.reasoningEffort;
  if (options.tools !== undefined) result.tools = options.tools;
  if (options.tool_choice !== undefined) result.tool_choice = options.tool_choice;
  if (options.toolChoice !== undefined) result.tool_choice = options.toolChoice;
  return result;
}

async function extractErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const data = await response.json() as Record<string, any>;
    return data.error?.message || data.message || fallback;
  } catch {
    return fallback;
  }
}

function isTemperatureDeprecatedForModel(model: string): boolean {
  if (!model) return false;
  const match = model.match(/claude-opus-(\d+)-(\d+)/i);
  if (!match) return false;
  const major = parseInt(match[1], 10);
  const minor = parseInt(match[2], 10);
  return major > 4 || (major === 4 && minor >= 7);
}

// ─── Anonymized Anthropic tool_use → OpenAI tool_calls ──────────────────────

type ContentBlock = { type: string; [key: string]: any };

function normalizeMessagesForProvider(messages: any[]): any[] {
  return messages.map((msg) => {
    if (!Array.isArray(msg.content)) return msg;

    const content = msg.content as ContentBlock[];
    const hasToolBlocks = content.some((b) => b.type === "tool_use" || b.type === "tool_result");
    if (!hasToolBlocks) return msg;

    if (msg.role === "assistant") {
      const textBlocks = content.filter((b) => b.type === "text");
      const toolBlocks = content.filter((b) => b.type === "tool_use");
      const textContent = textBlocks.map((b) => b.text || "").join("\n");
      const toolCalls = toolBlocks.map((b) => ({
        id: b.id || `call_${Date.now()}`,
        type: "function",
        function: { name: b.name || "", arguments: typeof b.input === "string" ? b.input : JSON.stringify(b.input || {}) },
      }));
      return { role: "assistant", content: textContent || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) };
    }

    if (msg.role === "user") {
      const toolResultBlocks = content.filter((b) => b.type === "tool_result");
      const textBlocks = content.filter((b) => b.type === "text");
      const toolMessages = toolResultBlocks.map((b) => ({
        role: "tool",
        tool_call_id: b.tool_use_id || "",
        content: typeof b.content === "string" ? b.content : JSON.stringify(b.content || ""),
      }));
      if (toolMessages.length > 0) {
        const results: any[] = [];
        if (textBlocks.length > 0) {
          results.push({ role: "user", content: textBlocks.map((b) => b.text || "").join("\n") });
        }
        results.push(...toolMessages);
        return results;
      }
    }

    return msg;
  }).flat();
}

// ─── OpenAI 兼容 Adapter ────────────────────────────────────────────────────

class OpenAIAdapter implements ProviderAdapter {
  protected config: ProviderConfig;

  constructor(config: ProviderConfig) {
    this.config = config;
  }

  async testConnection(apiKey: string, baseUrl?: string): Promise<{ success: boolean; models: string[]; error?: string }> {
    try {
      const models = await this.getModels(apiKey, baseUrl);
      return { success: true, models };
    } catch (error: any) {
      return { success: false, models: [], error: error.message };
    }
  }

  async getModels(apiKey: string, baseUrl?: string): Promise<string[]> {
    const base = (baseUrl || this.config.baseUrl).replace(/\/$/, "");
    const path = this.config.modelsPath ?? "/v1/models";
    const candidates = new Set<string>([
      `${base}${path}`,
      `${base}/v1/models`,
      `${base}/models`,
    ]);

    for (const url of candidates) {
      try {
        const response = await fetch(url, {
          headers: buildHeaders(this.config.type, apiKey),
        });
        if (!response.ok) continue;
        const data = await response.json() as Record<string, any>;
        const modelsList: any[] = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
        const names = modelsList
          .map((m: any) => m?.id || m?.name || m?.model || m?.model_id)
          .filter((n: any) => typeof n === "string" && n.trim());
        if (names.length > 0) return Array.from(new Set(names));
      } catch { /* continue */ }
    }
    return [];
  }

  async callChatCompletion(apiKey: string, model: string, messages: any[], baseUrl?: string, options?: any): Promise<any> {
    const base = baseUrl || this.config.baseUrl;
    const path = this.config.chatCompletionsPath ?? "/v1/chat/completions";
    const url = `${base}${path}`;

    const response = await fetch(url, {
      method: "POST",
      headers: buildHeaders(this.config.type, apiKey),
      body: JSON.stringify({ model, messages: normalizeMessagesForProvider(messages), ...normalizeOptions(options) }),
    });

    if (!response.ok) {
      throw new Error(await extractErrorMessage(response, `API error: ${response.status}`));
    }
    return response.json();
  }

  async *callChatCompletionStream(apiKey: string, model: string, messages: any[], baseUrl?: string, options?: any): AsyncGenerator<string, StreamUsage | undefined, unknown> {
    const base = baseUrl || this.config.baseUrl;
    const path = this.config.chatCompletionsPath ?? "/v1/chat/completions";
    const url = `${base}${path}`;

    const response = await fetch(url, {
      method: "POST",
      headers: { ...buildHeaders(this.config.type, apiKey), Accept: "text/event-stream" },
      body: JSON.stringify({ model, messages: normalizeMessagesForProvider(messages), ...normalizeOptions(options), stream: true, stream_options: { include_usage: true } }),
    });

    if (!response.ok) {
      throw new Error(await extractErrorMessage(response, `API error: ${response.status}`));
    }

    const usage = yield* parseSSEStream(response);
    return usage;
  }
}

// ─── Anthropic Adapter ──────────────────────────────────────────────────────

class AnthropicAdapter implements ProviderAdapter {
  private config: ProviderConfig;

  constructor(config: ProviderConfig) {
    this.config = config;
  }

  async testConnection(apiKey: string, baseUrl?: string): Promise<{ success: boolean; models: string[]; error?: string }> {
    try {
      const models = await this.getModels(apiKey, baseUrl);
      return { success: true, models };
    } catch (error: any) {
      return { success: false, models: [], error: error.message };
    }
  }

  async getModels(apiKey: string, baseUrl?: string): Promise<string[]> {
    const base = (baseUrl || this.config.baseUrl).replace(/\/$/, "");
    for (const url of [`${base}/v1/models`, `${base}/models`]) {
      try {
        const response = await fetch(url, {
          headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        });
        if (!response.ok) continue;
        const data = await response.json() as Record<string, any>;
        const modelsList: any[] = Array.isArray(data?.data) ? data.data : [];
        const names = modelsList
          .map((m: any) => m?.id)
          .filter((n: any) => typeof n === "string" && n.trim());
        if (names.length > 0) return Array.from(new Set(names));
      } catch { /* continue */ }
    }
    return [];
  }

  async callChatCompletion(apiKey: string, model: string, messages: any[], baseUrl?: string, options?: any): Promise<any> {
    const url = `${baseUrl || this.config.baseUrl}/v1/messages`;
    const opts = normalizeOptions(options);

    const systemMessages = messages.filter((m) => m.role === "system");
    const conversationMessages = messages
      .filter((m) => m.role !== "system")
      .map((msg: any) => ({ role: msg.role === "assistant" ? "assistant" : "user", content: msg.content }));

    const body: Record<string, any> = { model, max_tokens: opts.max_tokens ?? 4096, messages: conversationMessages };
    if (systemMessages.length > 0) body.system = systemMessages.map((m) => m.content).join("\n");

    if (!isTemperatureDeprecatedForModel(model)) {
      if (opts.temperature !== undefined) body.temperature = opts.temperature;
      else if (opts.top_p !== undefined) body.top_p = opts.top_p;
    }
    if (Array.isArray(opts.stop_sequences) && opts.stop_sequences.length > 0) body.stop_sequences = opts.stop_sequences;
    else if (typeof opts.stop === "string" && opts.stop.trim()) body.stop_sequences = [opts.stop];
    else if (Array.isArray(opts.stop) && opts.stop.length > 0) body.stop_sequences = opts.stop;
    if (opts.metadata && typeof opts.metadata === "object") body.metadata = opts.metadata;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify(body),
    });

    if (!response.ok) throw new Error(await extractErrorMessage(response, `API error: ${response.status}`));

    const data = await response.json() as Record<string, any>;
    return {
      id: data.id,
      choices: [{ message: { role: "assistant", content: data.content?.[0]?.text ?? "" }, finish_reason: data.stop_reason ?? "stop" }],
      usage: { prompt_tokens: data.usage?.input_tokens ?? 0, completion_tokens: data.usage?.output_tokens ?? 0, total_tokens: (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0) },
    };
  }

  async *callChatCompletionStream(apiKey: string, model: string, messages: any[], baseUrl?: string, options?: any): AsyncGenerator<string, StreamUsage | undefined, unknown> {
    const url = `${baseUrl || this.config.baseUrl}/v1/messages`;
    const opts = normalizeOptions(options);

    const systemMessages = messages.filter((m) => m.role === "system");
    const conversationMessages = messages.filter((m) => m.role !== "system").map((msg: any) => ({ role: msg.role === "assistant" ? "assistant" : "user", content: msg.content }));

    const body: Record<string, any> = { model, max_tokens: opts.max_tokens ?? 4096, messages: conversationMessages, stream: true };
    if (systemMessages.length > 0) body.system = systemMessages.map((m) => m.content).join("\n");

    if (!isTemperatureDeprecatedForModel(model)) {
      if (opts.temperature !== undefined) body.temperature = opts.temperature;
      else if (opts.top_p !== undefined) body.top_p = opts.top_p;
    }
    if (Array.isArray(opts.stop_sequences) && opts.stop_sequences.length > 0) body.stop_sequences = opts.stop_sequences;
    else if (typeof opts.stop === "string" && opts.stop.trim()) body.stop_sequences = [opts.stop];
    else if (Array.isArray(opts.stop) && opts.stop.length > 0) body.stop_sequences = opts.stop;
    if (opts.metadata && typeof opts.metadata === "object") body.metadata = opts.metadata;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01", Accept: "text/event-stream" },
      body: JSON.stringify(body),
    });

    if (!response.ok) throw new Error(await extractErrorMessage(response, `API error: ${response.status}`));

    const reader = response.body?.getReader();
    if (!reader) throw new Error("无法读取响应流");
    const decoder = new TextDecoder();
    let buffer = "", currentEvent = "";
    let inputTokens: number | undefined, outputTokens: number | undefined, cacheTokens: number | undefined;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.startsWith("event:")) { currentEvent = line.slice(6).trim(); continue; }
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          if (outputTokens === undefined && inputTokens === undefined) return undefined;
          return { prompt_tokens: inputTokens ?? 0, completion_tokens: outputTokens ?? 0, total_tokens: (inputTokens ?? 0) + (outputTokens ?? 0), cached_tokens: cacheTokens ?? 0 };
        }
        try {
          const parsed = JSON.parse(data);
          if (currentEvent === "message_start") {
            const u = parsed.message?.usage;
            if (u) { inputTokens = u.input_tokens; cacheTokens = u.cache_read_input_tokens; }
          } else if (currentEvent === "message_delta") {
            if (parsed.usage?.output_tokens) outputTokens = parsed.usage.output_tokens;
          } else if (parsed.type === "content_block_delta" && parsed.delta?.type === "text_delta") {
            yield parsed.delta.text;
          }
        } catch { /* ignore */ }
      }
    }
    if (outputTokens === undefined && inputTokens === undefined) return undefined;
    return { prompt_tokens: inputTokens ?? 0, completion_tokens: outputTokens ?? 0, total_tokens: (inputTokens ?? 0) + (outputTokens ?? 0), cached_tokens: cacheTokens ?? 0 };
  }
}

// ─── ByteDance 火山引擎 ARK Adapter ─────────────────────────────────────────

class ByteDanceAdapter implements ProviderAdapter {
  private config: ProviderConfig;

  constructor(config: ProviderConfig) { this.config = config; }

  async testConnection(apiKey: string, baseUrl?: string): Promise<{ success: boolean; models: string[]; error?: string }> {
    try { const models = await this.getModels(apiKey, baseUrl); return { success: true, models }; }
    catch (error: any) { return { success: false, models: [], error: error.message }; }
  }

  async getModels(apiKey: string, baseUrl?: string): Promise<string[]> {
    const base = (baseUrl || this.config.baseUrl).replace(/\/$/, "");
    for (const url of [`${base}/models`, `${base}/v1/models`]) {
      try {
        const response = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } });
        if (!response.ok) continue;
        const data = await response.json() as Record<string, any>;
        const modelsList: any[] = Array.isArray(data?.data) ? data.data : [];
        const names = modelsList
          .map((m: any) => m?.id || m?.name)
          .filter((n: any) => typeof n === "string" && n.trim());
        if (names.length > 0) return Array.from(new Set(names));
      } catch { /* continue */ }
    }
    return [];
  }

  async callChatCompletion(apiKey: string, model: string, messages: any[], baseUrl?: string, options?: any): Promise<any> {
    const base = (baseUrl || this.config.baseUrl).replace(/\/$/, "");
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, ...normalizeOptions(options) }),
    });
    if (!response.ok) throw new Error(await extractErrorMessage(response, `API error: ${response.status}`));
    return response.json();
  }

  async *callChatCompletionStream(apiKey: string, model: string, messages: any[], baseUrl?: string, options?: any): AsyncGenerator<string, StreamUsage | undefined, unknown> {
    const base = (baseUrl || this.config.baseUrl).replace(/\/$/, "");
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, Accept: "text/event-stream" },
      body: JSON.stringify({ model, messages, ...normalizeOptions(options), stream: true }),
    });
    if (!response.ok) throw new Error(await extractErrorMessage(response, `API error: ${response.status}`));
    const usage = yield* parseSSEStream(response);
    return usage;
  }
}

// ─── Huawei ModelArts MaaS Adapter ──────────────────────────────────────────

class HuaweiAdapter extends OpenAIAdapter {
  async callChatCompletion(apiKey: string, model: string, messages: any[], baseUrl?: string, options?: any): Promise<any> {
    const data = await super.callChatCompletion(apiKey, model, messages, baseUrl, options);
    for (const choice of data?.choices ?? []) {
      if (choice.message && choice.message.content == null && choice.message.reasoning_content) {
        choice.message.content = choice.message.reasoning_content;
      }
    }
    return data;
  }
}

// ─── Factory ────────────────────────────────────────────────────────────────

export class ProviderAdapterFactory {
  static getAdapter(type: ProviderType): ProviderAdapter {
    const config = findProvider(type);
    if (!config) throw new Error(`Unknown provider type: ${type}`);

    switch (type) {
      case "anthropic": return new AnthropicAdapter(config);
      case "bytedance":
      case "bytedance_coding_plan":
      case "bytedance_doubao": return new ByteDanceAdapter(config);
      case "huawei": return new HuaweiAdapter(config);
      default: return new OpenAIAdapter(config);
    }
  }
}
