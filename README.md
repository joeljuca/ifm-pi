# ifm-pi

[![GitHub Actions](https://github.com/joeljuca/ifm-pi/actions/workflows/checks.yml/badge.svg)](https://github.com/joeljuca/ifm-pi/actions/workflows/checks.yml)
[![npm version](https://img.shields.io/npm/v/ifm-pi.svg?color=red&logo=npm)](https://www.npmjs.com/package/ifm-pi)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg?logo=apache)](LICENSE)
[![GitHub](https://img.shields.io/badge/joeljuca/ifm--pi-white?logo=github&logoColor=black)](https://github.com/joeljuca/ifm-pi)
[![Codeberg](https://img.shields.io/badge/joeljuca/ifm--pi-blue?logo=codeberg&logoColor=white)](https://codeberg.org/joeljuca/ifm-pi)
[![Author](https://img.shields.io/badge/joeljuca.com-white?logo=google-chrome)](https://joeljuca.com)

[pi](https://pi.dev) extension for [IFM](https://ifm.ai) — the Institute of
Foundation Models (MBZUAI).

## Set up

With pi installed and ready to use, run:

```
pi install npm:ifm-pi
```

Get an API key in the [IFM Platform](https://platform.ifm.ai), set the
environment variable `IFM_API_KEY` with your key, and you should be ready to
go.

```sh
export IFM_API_KEY='<Your API key here>'
```

You're ready. Run pi normally; the extension loads automatically:

```
pi
```

## Use

Usage is mostly automatic. The extension will make your pi integrate
seamlessly with IFM, so you should be able to see their models when you
`/model`, the list will be reloaded when you `/reload`, etc.

Here's what the extension will do:

1. It registers `ifm` as a model provider in pi
1. Fetches a fresh list of available models from IFM when you open pi
1. Refresh the list of models when you `/model` or `/reload`
1. **API fetch**: The callback fetches models from the IFM `/v1/models`
   endpoint

### Notes

- **Model IDs contain slashes.** IFM's model IDs look like
  `IFM/K2-Horizon-375B-A23B`. In pi, reference them with the provider
  prefix: `ifm/IFM/K2-Horizon-375B-A23B` (pi splits on the first slash).
- **Every IFM chat model reasons.** The extension maps pi's thinking levels
  per model family: K2 Horizon offers low/medium/high; Jais 3 offers
  low/high (it rejects `medium`, so pi's default clamps up to `high`, which
  IFM recommends). Turning reasoning off is not possible — IFM's models are
  always-on reasoners — so `off` is hidden from the selector. Multi-turn
  reasoning replay (`reasoning_content`) is handled automatically.
- **Quota-based, not priced.** IFM keys are quota-based (10M tokens/day,
  resets 00:00 UTC); the extension reports zero cost since no prices are
  published.
- **Transcription-only models are skipped.** `IFM/Jais-ASR` only serves
  `/v1/audio/transcriptions`, so it never appears as a chat model.
- **Chat Completions only — no Responses API.** IFM also exposes
  `POST /v1/responses`, but it is stateless: the server keeps no
  conversation state (`store` is unsupported and `previous_response_id`
  returns 404), so every request must resend the full history — and
  preserving context across requests, the core of agentic apps, falls
  entirely on the client. Chat Completions keeps that context in the
  message history with `reasoning_content` replay, which pi handles
  natively. On top of that, `/v1/responses` currently serves only K2
  Horizon (Jais 3 advertises `/v1/chat/completions` alone) and IFM's own
  Pi guide prescribes Chat Completions. Worth revisiting if IFM expands
  Responses API support.

### Configuration

The extension uses the [Chat Completions
API](https://docs.ifm.ai/chat-completions) — the API every IFM chat model
supports. The base URL can be overridden:

| Env var            | Default                 | Description                                                   |
| ------------------ | ----------------------- | ------------------------------------------------------------- |
| `IFM_API_BASE_URL` | `https://api.ifm.ai/v1` | API base URL                                                  |
| `IFM_API_KEY`      | —                       | Your API key from the [IFM Platform](https://platform.ifm.ai) |

Or set it from your extension module:

```typescript
import { createIfmExtension } from "ifm-pi";

// Use a custom base URL
export default createIfmExtension({ apiBaseUrl: "https://example.com/v1" });
```

Precedence: config param > environment variable > default.

> 💡 Troubleshoot
>
> If something is not working properly, you're not seeing IFM's models when
> you `/model`, etc., the first place to check is your API key:
>
> ```sh
> echo $IFM_API_KEY
> ```
>
> Test it against the API:
>
> ```bash
> curl https://api.ifm.ai/v1/models -H "Authorization: Bearer $IFM_API_KEY"
> ```
>
> Reload pi (while in pi, run `/reload`). Check pi's console output for
> error messages, you'll most certainly find insights on what's wrong.
>
> If nothing works and you believe it's a bug in the extension itself, open
> an issue at [https://github.com/joeljuca/ifm-pi/issues](https://github.com/joeljuca/ifm-pi/issues).

## Contribute

See: [CONTRIBUTING.md](CONTRIBUTING.md)

## License

[Apache-2.0](LICENSE) © [Joel Jucá](https://joeljuca.com)
