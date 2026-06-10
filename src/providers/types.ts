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

export type ProviderType =
  | "openai"
  | "anthropic"
  | "google"
  | "meta"
  | "zhipu"
  | "moonshot"
  | "deepseek"
  | "minimax"
  | "alibaba"
  | "tencent"
  | "bytedance"
  | "bytedance_coding_plan"
  | "bytedance_doubao"
  | "huawei"
  | "openrouter"
  | "labnana"
  | "xai"
  | "xiaomi_mimo";

export interface ProviderConfig {
  type: ProviderType;
  name: string;
  baseUrl: string;
  modelsPath?: string;
  chatCompletionsPath?: string;
  headers?: Record<string, string>;
  isTemperatureDeprecated?: boolean;
}

export interface ProviderTestResult {
  success: boolean;
  models: string[];
  error?: string;
  latencyMs?: number;
}

/**
 * 内置供应商配置。
 * 所有 URL 均为各供应商的公开 API 端点。
 */
export const PROVIDERS: ReadonlyArray<ProviderConfig> = [
  {
    type: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com",
    modelsPath: "/v1/models",
    chatCompletionsPath: "/v1/chat/completions",
  },
  {
    type: "anthropic",
    name: "Anthropic",
    baseUrl: "https://api.anthropic.com",
    chatCompletionsPath: "/v1/messages",
    headers: {
      "anthropic-version": "2023-06-01",
    },
    isTemperatureDeprecated: true,
  },
  {
    type: "google",
    name: "Google AI (Gemini)",
    baseUrl: "https://generativelanguage.googleapis.com",
    chatCompletionsPath: "/v1beta/openai/chat/completions",
  },
  {
    type: "meta",
    name: "Meta (Llama via Groq)",
    baseUrl: "https://api.groq.com/openai",
    modelsPath: "/v1/models",
    chatCompletionsPath: "/v1/chat/completions",
  },
  {
    type: "zhipu",
    name: "智谱 AI",
    baseUrl: "https://open.bigmodel.cn",
    chatCompletionsPath: "/api/paas/v4/chat/completions",
  },
  {
    type: "moonshot",
    name: "Kimi (Moonshot)",
    baseUrl: "https://api.moonshot.cn",
    modelsPath: "/v1/models",
    chatCompletionsPath: "/v1/chat/completions",
  },
  {
    type: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    chatCompletionsPath: "/v1/chat/completions",
  },
  {
    type: "minimax",
    name: "MiniMax",
    baseUrl: "https://api.minimax.chat",
    chatCompletionsPath: "/v1/text/chatcompletion_v2",
  },
  {
    type: "alibaba",
    name: "Alibaba 百炼平台",
    baseUrl: "https://dashscope.aliyuncs.com",
    modelsPath: "/compatible-mode/v1/models",
    chatCompletionsPath: "/compatible-mode/v1/chat/completions",
  },
  {
    type: "tencent",
    name: "Tencent Hunyuan",
    baseUrl: "https://api.hunyuan.cloud.tencent.com",
    chatCompletionsPath: "/v1/chat/completions",
  },
  {
    type: "bytedance",
    name: "ByteDance Ark",
    baseUrl: "https://ark.cn-beijing.volces.com",
    chatCompletionsPath: "/api/v3/chat/completions",
  },
  {
    type: "bytedance_coding_plan",
    name: "ByteDance Coding Plan",
    baseUrl: "https://ark.cn-beijing.volces.com",
    chatCompletionsPath: "/api/v3/chat/completions",
  },
  {
    type: "bytedance_doubao",
    name: "ByteDance Doubao",
    baseUrl: "https://ark.cn-beijing.volces.com",
    chatCompletionsPath: "/api/v3/chat/completions",
  },
  {
    type: "huawei",
    name: "华为云 ModelArts MaaS",
    baseUrl: "https://api.modelarts-maas.com",
    chatCompletionsPath: "/v1/chat/completions",
  },
  {
    type: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    chatCompletionsPath: "/chat/completions",
  },
  {
    type: "labnana",
    name: "Labnana OpenAPI",
    baseUrl: "https://api.labnana.com",
    chatCompletionsPath: "/v1/chat/completions",
  },
  {
    type: "xai",
    name: "xAI Grok",
    baseUrl: "https://api.x.ai/v1",
    chatCompletionsPath: "/chat/completions",
  },
  {
    type: "xiaomi_mimo",
    name: "小米 MiMo",
    baseUrl: "https://api.xiaomimimo.com",
    chatCompletionsPath: "/v1/chat/completions",
  },
];

/**
 * 按类型查找供应商配置。
 */
export function findProvider(type: ProviderType): ProviderConfig | undefined {
  return PROVIDERS.find((p) => p.type === type);
}

/**
 * 检查指定类型是否弃用 temperature 参数。
 */
export function isTemperatureDeprecated(type: ProviderType): boolean {
  const provider = findProvider(type);
  return provider?.isTemperatureDeprecated === true;
}
