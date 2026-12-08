/**
 * pi extension for IFM (Institute of Foundation Models)
 *
 * @packageDocumentation
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import Debug from "debug";

const debug = Debug("ifm-pi");

interface IfmConfig {
  apiBaseUrl?: string;
}

export const DEFAULT_CONFIG: Required<IfmConfig> = {
  apiBaseUrl: "https://api.ifm.ai/v1",
};

interface IfmModel {
  id: string;
  display_name?: string;
  context_length?: number | null;
  max_model_len?: number | null;
  supported_endpoints?: string[];

  // additional fields
  [key: string]: unknown;
}

interface ModelsResponse {
  data: IfmModel[];
}

/** pi env-interpolation template resolved by pi at request time. */
const API_KEY_TEMPLATE = "$IFM_API_KEY";

/**
 * pi thinking levels -> IFM `reasoning_effort` values.
 *
 * IFM's chat models are always-on reasoners: there is no way to turn
 * reasoning off (the Responses API rejects `effort: "none"`, and Chat
 * Completions documents only low/medium/high). A `null` map entry hides the
 * level from pi's selector instead of failing at request time.
 *
 * `off` and `minimal` are hidden on every IFM model: "off" is impossible and
 * `minimal` would pass through as `reasoning_effort: "minimal"`, which IFM
 * does not accept.
 *
 * K2 Horizon: low/medium/high are all accepted (only `high` changes
 * behavior; low/medium are accepted for compatibility).
 * Jais 3: `low` and `high` only — it rejects `medium` (hidden here).
 *
 * Do NOT "simplify" these maps: pi's default thinking level is "medium", and
 * clamping only moves UP the selector — a hidden `medium` on Jais clamps to
 * "high", which is what IFM recommends.
 * https://docs.ifm.ai/chat-completions/reasoning
 */
const K2_THINKING_LEVEL_MAP = {
  off: null,
  minimal: null,
};

const JAIS_THINKING_LEVEL_MAP = {
  off: null,
  minimal: null,
  medium: null,
};

/** Pi thinking level map per IFM model family. */
function thinkingLevelMap(
  modelId: string,
): typeof K2_THINKING_LEVEL_MAP | typeof JAIS_THINKING_LEVEL_MAP {
  return modelId.includes("Jais") ? JAIS_THINKING_LEVEL_MAP : K2_THINKING_LEVEL_MAP;
}

/**
 * Compatibility flags for IFM's OpenAI-compatible Chat Completions API
 * (https://docs.ifm.ai/chat-completions):
 *
 * - supportsDeveloperRole: false — REQUIRED: IFM rejects the `developer`
 *   role (IFM's own Pi integration guide sets this flag); pi must send the
 *   instruction role as `system`.
 * - requiresReasoningContentOnAssistantMessages: true — REQUIRED: IFM is
 *   stateless; every assistant message must replay `reasoning_content`
 *   verbatim or the API returns HTTP 400 (empty string is valid — keep it,
 *   never drop it).
 * - supportsReasoningEffort: true — `reasoning_effort` on Chat Completions;
 *   thinking arrives in `reasoning_content`.
 * - maxTokensField: "max_tokens" — IFM's documented field. pi's detected
 *   default for ifm.ai would be `max_completion_tokens`, which IFM does not
 *   document.
 * - supportsStore: false — `store` is not an IFM parameter; don't send it.
 * - supportsStrictMode: false — `strict` is not documented by IFM; pi omits
 *   the field entirely when this is false.
 * - supportsLongCacheRetention: false — `prompt_cache_retention` is not an
 *   IFM parameter; don't send it even with `--cache-retention long`.
 * - sendSessionAffinityHeaders + sessionAffinityFormat: "openrouter" — sends
 *   the `X-Session-ID` header: IFM's documented session-affinity header
 *   (best-effort vLLM Router KV-cache optimization, per-session stable).
 *   "openrouter" is pi's header-name preset for `x-session-id`; the default
 *   "openai" preset sends other header names that IFM does not document.
 *
 * Left at pi's defaults on purpose: `stream_options.include_usage` and
 * `finish_reason` (standard OpenAI/vLLM behavior). Not verified live — no
 * API key was available while writing this.
 */
const IFM_COMPAT = {
  supportsDeveloperRole: false,
  requiresReasoningContentOnAssistantMessages: true,
  supportsReasoningEffort: true,
  maxTokensField: "max_tokens" as const,
  supportsStore: false,
  supportsStrictMode: false,
  supportsLongCacheRetention: false,
  sendSessionAffinityHeaders: true,
  sessionAffinityFormat: "openrouter" as const,
};

type InputModality = "text" | "image";

/** IFM chat models are text-only (no vision endpoints in the catalog). */
const TEXT_ONLY_INPUT: InputModality[] = ["text"];

/**
 * IFM's catalog mixes chat models with transcription-only ones
 * (IFM/Jais-ASR advertises only /v1/audio/transcriptions). Only register
 * models that can serve Chat Completions; a model that omits the
 * `supported_endpoints` field entirely is assumed to be chat-capable.
 */
function isChatModel(model: IfmModel): boolean {
  return (
    model.supported_endpoints === undefined ||
    model.supported_endpoints.includes("/v1/chat/completions")
  );
}

/**
 * IFM's /v1/models payload omits `context_length` for Jais 3 even though the
 * docs advertise 512K (524288 tokens) for every chat model. Fallback for
 * that one model only — any other model missing a context window fails
 * loudly rather than registering a guessed value.
 */
const CONTEXT_WINDOW_FALLBACKS: Record<string, number> = {
  "IFM/Jais-3-MoVA-36B-A4B": 524_288,
};

/**
 * Creates the provider extension
 *
 * @param config - Optional configuration overrides
 * @returns Extension factory function for pi
 *
 * IFM supports the Chat Completions API on every chat model; there is no
 * format choice.
 *
 * Configuration precedence: config param > environment variable > default.
 * Environment variables: IFM_API_KEY, IFM_API_BASE_URL.
 *
 * @example
 * ```typescript
 * import { createIfmExtension } from "ifm-pi";
 *
 * export default createIfmExtension();
 *
 * // Use a custom base URL
 * export default createIfmExtension({ apiBaseUrl: "https://example.com/v1" });
 * ```
 */
export function createIfmExtension(config?: IfmConfig) {
  // Do NOT merge defaults into `config` first — that would make every field
  // "defined" and hide the env fallback below.
  const apiBaseUrl =
    config?.apiBaseUrl ?? process.env.IFM_API_BASE_URL ?? DEFAULT_CONFIG.apiBaseUrl;
  const apiKey = API_KEY_TEMPLATE;

  debug("config: apiBaseUrl=%s", apiBaseUrl);

  return function ifmExtension(pi: ExtensionAPI): void {
    pi.on("input", async (event, ctx) => {
      if (event.text === "/login ifm") {
        debug("`/login ifm` intercepted, showing API key notice");
        ctx.ui.notify(
          "Authentication is API key-only. Set IFM_API_KEY environment variable.",
          "info",
        );
        return { action: "handled" };
      }
      return { action: "continue" };
    });

    pi.registerProvider("ifm", {
      name: "IFM",
      api: "openai-completions",
      baseUrl: apiBaseUrl,
      authHeader: true,
      apiKey: apiKey,

      async refreshModels(context: {
        signal: AbortSignal;
        credential?: { type: string; key?: string };
      }) {
        const { signal, credential } = context;
        const modelsUrl = `${apiBaseUrl}/models`;
        debug("fetching models from %s", modelsUrl);

        // Prefer pi's stored credential; fall back to the env var at call time
        // (never capture it at factory time — the key may be set later).
        const key =
          (credential?.type === "api_key" ? credential.key : undefined) ??
          process.env.IFM_API_KEY ??
          "";

        const response = await fetch(modelsUrl, {
          signal,
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${key}`,
          },
        });

        debug("response status: %d", response.status);

        if (!response.ok) {
          const errorText = await response.text();
          debug("error: %s", errorText);
          throw new Error(
            `Failed to fetch IFM models: ${response.status} ${response.statusText}\n${errorText}`,
          );
        }

        const payload = (await response.json()) as ModelsResponse;

        if (!Array.isArray(payload.data)) {
          debug("invalid payload: %o", payload);
          throw new Error("Invalid response format: expected 'data' to be an array");
        }

        debug("received %d models", payload.data.length);

        return payload.data.filter(isChatModel).map((model) => {
          // Strictly IFM's own metadata — no invented defaults. pi requires
          // a context window, so a payload change must fail loudly, not
          // silently register a model with a wrong context window.
          const contextWindow =
            model.context_length ?? model.max_model_len ?? CONTEXT_WINDOW_FALLBACKS[model.id];
          if (contextWindow === undefined) {
            debug("missing context window for model %s: %o", model.id, model);
            throw new Error(
              `IFM model "${model.id}" is missing metadata: ` +
                `context_length=${model.context_length ?? "absent"}. ` +
                `The /v1/models payload shape may have changed.`,
            );
          }

          // IFM publishes no max-output figure per model; the context window
          // is the only defensible upper bound.
          const maxTokens = contextWindow;

          return {
            id: model.id,
            name: model.display_name ?? model.id,
            // Every IFM chat model is a reasoning model (K2 Horizon and
            // Jais 3 both reason by default; there is no non-reasoning chat
            // model in the catalog).
            reasoning: true,
            thinkingLevelMap: thinkingLevelMap(model.id),
            input: TEXT_ONLY_INPUT,
            // IFM has no token pricing: keys are quota-based (10M tokens/day,
            // resets 00:00 UTC) and /v1/models publishes no prices.
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow,
            maxTokens,
            compat: IFM_COMPAT,
          };
        });
      },
    });
  };
}

export default createIfmExtension();
