import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createIfmExtension, DEFAULT_CONFIG } from "./index.js";

function mockFetch() {
  const fn = vi.fn();
  vi.stubGlobal("fetch", fn);
  return fn;
}

function mockResponse(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    status: 200,
    statusText: "OK",
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

function mockPi() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  return {
    on: vi.fn((event: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(event, handler);
    }),
    registerProvider: vi.fn(),
    _handler(event: string) {
      return handlers.get(event);
    },
  };
}

function mockCtx() {
  return { ui: { notify: vi.fn() } };
}

const ENV_VARS = ["IFM_API_BASE_URL", "IFM_API_KEY"] as const;

const ENV_BACKUP: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const name of ENV_VARS) {
    ENV_BACKUP[name] = process.env[name];
    // Start every test from a clean slate
    delete process.env[name];
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of ENV_VARS) {
    const value = ENV_BACKUP[name];
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
});

describe("createIfmExtension", () => {
  it("returns a function", () => {
    expect(createIfmExtension()).toBeInstanceOf(Function);
  });

  describe("config precedence: config param > env var > default", () => {
    it("uses defaults when nothing is provided", () => {
      const pi = mockPi();
      createIfmExtension()(pi as never);

      expect(pi.registerProvider).toHaveBeenCalledWith(
        "ifm",
        expect.objectContaining({
          baseUrl: DEFAULT_CONFIG.apiBaseUrl,
          apiKey: "$IFM_API_KEY",
          authHeader: true,
          api: "openai-completions",
        }),
      );
    });

    it("registers $IFM_API_KEY so pi resolves the key at request time", () => {
      // Even with the env var set, pi receives the template and resolves it
      // per request — the factory never captures a key value.
      process.env.IFM_API_KEY = "abc123def456abc123def456abc123def456";
      const pi = mockPi();
      createIfmExtension()(pi as never);

      expect(pi.registerProvider).toHaveBeenCalledWith(
        "ifm",
        expect.objectContaining({
          apiKey: "$IFM_API_KEY",
        }),
      );
    });

    it("reads IFM_API_BASE_URL env var", () => {
      process.env.IFM_API_BASE_URL = "https://selfhosted.example.com/v1";
      const pi = mockPi();
      createIfmExtension()(pi as never);

      expect(pi.registerProvider).toHaveBeenCalledWith(
        "ifm",
        expect.objectContaining({
          baseUrl: "https://selfhosted.example.com/v1",
        }),
      );
    });

    it("config param overrides IFM_API_BASE_URL env var", () => {
      process.env.IFM_API_BASE_URL = "https://env.example.com/v1";
      const pi = mockPi();
      createIfmExtension({ apiBaseUrl: "https://config.example.com/v1" })(pi as never);

      expect(pi.registerProvider).toHaveBeenCalledWith(
        "ifm",
        expect.objectContaining({
          baseUrl: "https://config.example.com/v1",
        }),
      );
    });
  });
});

describe("extension function", () => {
  it("registers the provider with name 'ifm'", () => {
    const pi = mockPi();
    createIfmExtension()(pi as never);

    expect(pi.registerProvider).toHaveBeenCalledWith("ifm", expect.any(Object));
  });

  it("registers an input listener", () => {
    const pi = mockPi();
    createIfmExtension()(pi as never);

    expect(pi.on).toHaveBeenCalledWith("input", expect.any(Function));
  });

  describe("/login ifm interception", () => {
    it("returns { action: 'handled' } and shows a notification", async () => {
      const pi = mockPi();
      createIfmExtension()(pi as never);

      const handler = pi._handler("input");
      const ctx = mockCtx();
      const result = await handler!({ text: "/login ifm" }, ctx);

      expect(result).toEqual({ action: "handled" });
      expect(ctx.ui.notify).toHaveBeenCalledWith(expect.stringContaining("API key"), "info");
    });

    it("returns { action: 'continue' } for other inputs", async () => {
      const pi = mockPi();
      createIfmExtension()(pi as never);

      const handler = pi._handler("input");
      const ctx = mockCtx();
      const result = await handler!({ text: "/model" }, ctx);

      expect(result).toEqual({ action: "continue" });
      expect(ctx.ui.notify).not.toHaveBeenCalled();
    });
  });
});

describe("refreshModels", () => {
  let fetch: ReturnType<typeof mockFetch>;
  let pi: ReturnType<typeof mockPi>;
  let provider: Record<string, unknown>;

  beforeEach(() => {
    fetch = mockFetch();
    pi = mockPi();
    createIfmExtension()(pi as never);
    provider = pi.registerProvider.mock.calls[0][1];
  });

  it("fetches from {baseUrl}/models", async () => {
    fetch.mockResolvedValue(mockResponse({ data: [] }));

    await provider.refreshModels({ signal: new AbortController().signal });

    expect(fetch).toHaveBeenCalledWith(
      `${DEFAULT_CONFIG.apiBaseUrl}/models`,
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  it("sends the Authorization header", async () => {
    process.env.IFM_API_KEY = "my_test_key";
    fetch.mockResolvedValue(mockResponse({ data: [] }));

    await provider.refreshModels({ signal: new AbortController().signal });

    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer my_test_key",
        }),
      }),
    );
  });

  it("prefers a stored credential over the env var", async () => {
    process.env.IFM_API_KEY = "env_key";
    fetch.mockResolvedValue(mockResponse({ data: [] }));

    await provider.refreshModels({
      signal: new AbortController().signal,
      credential: { type: "api_key", key: "stored_key" },
    });

    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer stored_key",
        }),
      }),
    );
  });

  it("passes the abort signal", async () => {
    const signal = new AbortController().signal;
    fetch.mockResolvedValue(mockResponse({ data: [] }));

    await provider.refreshModels({ signal });

    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ signal }));
  });

  it("maps models from the response", async () => {
    // Shape verified against GET https://api.ifm.ai/v1/models
    fetch.mockResolvedValue(
      mockResponse({
        object: "list",
        data: [
          {
            id: "IFM/K2-Horizon-375B-A23B",
            object: "model",
            created: 1783468800,
            owned_by: "MBZUAI",
            display_name: "K2 Horizon 375B A23B",
            max_model_len: 524_288,
            context_length: 524_288,
            supported_endpoints: ["/v1/chat/completions", "/v1/responses"],
          },
        ],
      }),
    );

    const models = await provider.refreshModels({ signal: new AbortController().signal });

    expect(models).toEqual([
      {
        id: "IFM/K2-Horizon-375B-A23B",
        name: "K2 Horizon 375B A23B",
        reasoning: true,
        thinkingLevelMap: { off: null, minimal: null },
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 524_288,
        maxTokens: 524_288,
        compat: {
          supportsDeveloperRole: false,
          requiresReasoningContentOnAssistantMessages: true,
          supportsReasoningEffort: true,
          maxTokensField: "max_tokens",
          supportsStore: false,
          supportsStrictMode: false,
          supportsLongCacheRetention: false,
          sendSessionAffinityHeaders: true,
          sessionAffinityFormat: "openrouter",
        },
      },
    ]);
  });

  it("falls back to the documented 512K context window for Jais 3", async () => {
    // The payload omits context_length for Jais 3; the docs advertise 512K.
    fetch.mockResolvedValue(
      mockResponse({
        data: [
          {
            id: "IFM/Jais-3-MoVA-36B-A4B",
            display_name: "Jais 3 MoVA 36B A4B",
            supported_endpoints: ["/v1/chat/completions"],
          },
        ],
      }),
    );

    const models = await provider.refreshModels({ signal: new AbortController().signal });

    expect(models[0]).toMatchObject({
      contextWindow: 524_288,
      maxTokens: 524_288,
    });
  });

  it("hides thinking levels IFM rejects: medium on Jais, off/minimal everywhere", async () => {
    fetch.mockResolvedValue(
      mockResponse({
        data: [
          {
            id: "IFM/K2-Horizon-375B-A23B",
            context_length: 524_288,
            supported_endpoints: ["/v1/chat/completions"],
          },
          {
            id: "IFM/Jais-3-MoVA-36B-A4B",
            context_length: 524_288,
            supported_endpoints: ["/v1/chat/completions"],
          },
        ],
      }),
    );

    const models = await provider.refreshModels({ signal: new AbortController().signal });

    // K2 accepts low/medium/high.
    expect(models[0].thinkingLevelMap).toEqual({ off: null, minimal: null });
    // Jais rejects medium — hidden so pi clamps the default "medium" up to "high".
    expect(models[1].thinkingLevelMap).toEqual({ off: null, minimal: null, medium: null });
  });

  it("throws instead of guessing when a model lacks a context window", async () => {
    // No silent fallback: a payload shape change must fail loudly.
    fetch.mockResolvedValue(
      mockResponse({
        data: [
          {
            id: "IFM/mystery-model",
            display_name: "Mystery",
            supported_endpoints: ["/v1/chat/completions"],
          },
        ],
      }),
    );

    await expect(provider.refreshModels({ signal: new AbortController().signal })).rejects.toThrow(
      /IFM\/mystery-model.*missing metadata/,
    );
  });

  it("skips transcription-only models (e.g. IFM/Jais-ASR)", async () => {
    fetch.mockResolvedValue(
      mockResponse({
        data: [
          {
            id: "IFM/Jais-ASR",
            display_name: "Jais ASR",
            supported_endpoints: ["/v1/audio/transcriptions"],
          },
          {
            id: "IFM/K2-Horizon-375B-A23B",
            context_length: 524_288,
            supported_endpoints: ["/v1/chat/completions"],
          },
        ],
      }),
    );

    const models = await provider.refreshModels({ signal: new AbortController().signal });

    expect(models.map((m) => m.id)).toEqual(["IFM/K2-Horizon-375B-A23B"]);
  });

  it("keeps models that omit supported_endpoints", async () => {
    fetch.mockResolvedValue(
      mockResponse({
        data: [{ id: "IFM/future-model", context_length: 131_072 }],
      }),
    );

    const models = await provider.refreshModels({ signal: new AbortController().signal });

    expect(models.map((m) => m.id)).toEqual(["IFM/future-model"]);
  });

  it("uses display_name when available", async () => {
    fetch.mockResolvedValue(
      mockResponse({
        data: [
          {
            id: "IFM/K2-Horizon-375B-A23B",
            display_name: "K2 Horizon 375B A23B",
            context_length: 524_288,
            supported_endpoints: ["/v1/chat/completions"],
          },
        ],
      }),
    );

    const models = await provider.refreshModels({ signal: new AbortController().signal });

    expect(models[0].name).toBe("K2 Horizon 375B A23B");
  });

  it("uses the model id as the name when display_name is absent", async () => {
    fetch.mockResolvedValue(
      mockResponse({
        data: [
          {
            id: "IFM/anonymous-model",
            context_length: 8_192,
            supported_endpoints: ["/v1/chat/completions"],
          },
        ],
      }),
    );

    const models = await provider.refreshModels({ signal: new AbortController().signal });

    expect(models[0].name).toBe("IFM/anonymous-model");
  });

  it("throws on non-ok response", async () => {
    fetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            message: "Invalid API key",
            type: "authentication_error",
            code: "invalid_api_key",
          },
        }),
        {
          status: 401,
          statusText: "Unauthorized",
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    await expect(provider.refreshModels({ signal: new AbortController().signal })).rejects.toThrow(
      /Failed to fetch IFM models/,
    );
  });

  it("throws when response body lacks data array", async () => {
    fetch.mockResolvedValue(mockResponse({ error: "not found" }));

    await expect(provider.refreshModels({ signal: new AbortController().signal })).rejects.toThrow(
      /Invalid response format/,
    );
  });
});
