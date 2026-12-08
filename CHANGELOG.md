# Changelog

Based on [Keep a Changelog](https://keepachangelog.com).

<!--
Templates:

    ## [Unreleased]

    ### Added

    ### Changed

    ### Fixed

    ### Removed

    ## [X.Y.Z] - 1970-01-01

    ### Added

    ### Changed

    ### Fixed

    ### Removed
-->

## [Unreleased]

## [0.1.0] - 2026-12-08

### Added

- Registers IFM as a model provider in pi, with model discovery on `/model` and refresh on `/reload`
- Uses the [Chat Completions API](https://docs.ifm.ai/chat-completions) — the API every IFM chat model supports
- Model discovery from `GET /v1/models`: display name, context window, and endpoint filtering come straight from IFM's payload; transcription-only models (IFM/Jais-ASR) are skipped, and a model missing its context window raises an error instead of registering a guessed value
- Documented 512K context-window fallback for IFM/Jais-3-MoVA-36B-A4B, whose payload omits `context_length` while the docs advertise 512K
- Thinking-level control mapped per model family: K2 Horizon exposes low/medium/high, Jais 3 exposes low/high (it rejects `medium`); `off` and `minimal` are hidden because IFM cannot disable reasoning
- API compatibility flags tailored to IFM's documented behavior: `system` instead of `developer`, verbatim `reasoning_content` replay on multi-turn (a hard HTTP 400 requirement), `max_tokens` field, no `store`/`strict`/`prompt_cache_retention`, and the documented `X-Session-ID` session-affinity header
- API key resolved by pi per request from the `$IFM_API_KEY` environment template
- Configuration via `IFM_API_KEY` and `IFM_API_BASE_URL` — precedence: config param > environment > default
- `/login ifm` interception with an API-key notice
- README with setup instructions, configuration reference, and troubleshooting guide

[Unreleased]: https://github.com/joeljuca/ifm-pi/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/joeljuca/ifm-pi/releases/tag/v0.1.0
