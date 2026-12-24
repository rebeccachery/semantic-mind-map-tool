# Semantic Audio Map

**Talk through an idea, get an editable mind map.** Record a voice memo and the app transcribes it, pulls out the key ideas and how they relate, and draws them as a graph you can rearrange, rename and keep growing with more memos.

[![CI](https://github.com/rebeccachery/semantic-mind-map-tool/actions/workflows/ci.yml/badge.svg)](https://github.com/rebeccachery/semantic-mind-map-tool/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)
![Deployed on Vercel](https://img.shields.io/badge/deployed-Vercel-000)

**Try it:** [explore a sample map](https://semantic-audio-map.vercel.app/demo), no code needed. Recording your own memos is in private beta; ask me for an invite code via my GitHub profile.

![Demo: two voice memos become one mind map, then a node is renamed inline](docs/demo.gif)

<sub>Demo recorded with sample memos and canned AI responses, so it's reproducible without an API key. Everything else in the recording is the real app.</sub>

## What it does

- **Record or upload** a memo in the browser. It's transcribed with Whisper.
- **Get a map:** an LLM extracts 4–10 ideas, a root topic and labelled relationships, laid out as a radial graph ([React Flow](https://reactflow.dev)).
- **Keep talking:** each new memo is merged into the same map. New ideas attach to related existing ones, and duplicates are skipped.
- **Edit freely:** drag nodes, double-click to rename, draw or delete connections.
- **Export** as PNG, Markdown or JSON. A JSON export (transcripts included) can be imported back.

## How it works

```mermaid
flowchart LR
    A["Browser recorder<br/>32 kbps Opus"] -->|audio| T["/api/transcribe"]
    T -->|Whisper| G[("Groq")]
    T -->|transcript| C{"First memo?"}
    C -->|yes| E["/api/extract"]
    C -->|no| M["/api/merge<br/>+ existing map"]
    E -->|strict JSON schema| G
    M -->|strict JSON schema| G
    E -->|nodes + edges| L["Radial layout"]
    M -->|new nodes + edges| L
    L --> R["React Flow canvas<br/>autosaved locally"]
```

Every API route passes through the same guard: invite-code session, then rate limits, then input validation. Only after that does it call the model.

## Engineering highlights

**Reliable structured output from any model**
- A provider-agnostic LLM layer (`lib/llm.ts`). Any OpenAI-compatible API (Groq, OpenAI, OpenRouter, Gemini, Ollama) works by changing environment variables only.
- One zod schema per payload generates the strict JSON Schema sent to the model *and* validates what comes back, so the contract and the checks can't drift apart.
- If a model rejects strict schema mode, the call falls back to JSON mode with the schema in the prompt and remembers that for later calls. Invalid replies get one repair retry that shows the model its own validation errors (`lib/structured.ts`).
- Model output is normalized before it reaches the UI: duplicate ids, extra roots, dangling and repeated edges, and merge nodes that duplicate existing labels are all fixed.

**Built to be measured**
- The API and the eval harness call the same functions (`extractMap`, `extractMergeDelta`). A variant is just config: `<prompt>@<provider>:<model>`.
- Prompts are versioned (`lib/prompts/`), and each response reports the variant that produced it in an `x-llm-variant` header.
- The gold-fixture format and validator for the eval harness are in place (`eval/`). Scoring and a CI quality gate are next (see [Evals](#evals)).

**Production hardening**
- **Invite-code gate:** HMAC-signed, HttpOnly session cookies. Checked in `proxy.ts` *and* again inside every AI route. Removing a code revokes its sessions.
- **Rate limits in Upstash Redis:** per session (20 memos/hour, 60/day), per IP and app-wide (500/day). Blocked requests get a `429` with `Retry-After`. Sign-in attempts are limited separately.
- **Fails closed:** if a Vercel deployment is missing its access or rate-limit config, the app refuses visitors instead of running open.
- **Input limits** on transcripts, audio size and type, and map size. Uploads are capped under Vercel's body limit, and oversized files are rejected in the browser before upload.
- **Safe errors:** users see friendly messages with a request id; provider details stay in server logs. Logs never contain transcripts or audio.
- **CSP and security headers**, a microphone-only `Permissions-Policy`, and a plain-language [privacy page](https://semantic-audio-map.vercel.app/privacy).

**Tested**
- 127 unit tests (Vitest): the structured-output fallback with a mocked LLM, normalization, sessions and token tampering, rate-limit windows, import repair, and more.
- 11 Playwright end-to-end tests on a production build, with the gate on: the record → map → edit → grow flow, an edit made while a merge is still in flight, invite sign-in, `401`/`429` responses, import/export, CSP and save-failure handling.
- GitHub Actions runs lint, typecheck, `npm audit`, unit tests, fixture validation, a build and the e2e tests on every push and PR.

## Tech stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · React Flow (`@xyflow/react`) · zod · OpenAI SDK against Groq (`whisper-large-v3`, `openai/gpt-oss-120b`) · Upstash Redis · Vitest · Playwright · Vercel

## Run it locally

Requires Node.js 20.11+ and a [Groq API key](https://console.groq.com/keys) (free tier) or any OpenAI-compatible key.

```bash
npm install
cp .env.example .env.local   # set LLM_API_KEY=...
npm run dev                  # http://localhost:3000
```

Locally the invite gate is off and rate limits use an in-memory store, so only `LLM_API_KEY` is required. `.env.example` documents every setting: provider and model, prompt versions, upload limits, access codes, Upstash and rate limits.

## Tests

```bash
npm run lint && npm run typecheck
npm test               # unit tests
npm run test:e2e       # Playwright (AI mocked; first run: npx playwright install chromium)
npm run eval:validate  # validate eval gold fixtures
```

## Evals

The goal is to change prompts and models based on measurements rather than impressions. Plan:

| Stage | Status |
|---|---|
| Shared code path, versioned prompts, provider-agnostic client | ✅ Done |
| Gold-fixture format (aliases, required/optional nodes, hallucination traps, reviewer sign-off) + validator | ✅ Done |
| 24–30 human-reviewed gold transcripts covering rambling, self-corrections, lists, ASR noise, merges | Next |
| Offline scorer: alias + local-embedding matching, Hungarian assignment, node/edge F1, hallucination rate | Planned |
| Runner with response cache and replay, paired comparisons with bootstrap CIs | Planned |
| CI gate: fail a PR when quality drops past the measured run-to-run noise | Planned |

## Project layout

```
app/
  page.tsx                 UI: record → transcribe → extract/merge → render
  access/, privacy/        Invite-code page, privacy page
  demo/                    Public sample map (no AI calls)
  api/{transcribe,extract,merge,access}/route.ts
components/                Recorder, MindMap (React Flow), EditableNode
lib/
  llm.ts, structured.ts    Provider config; structured output with fallback + repair
  extract.ts, mergeExtract.ts, transcribe.ts
  prompts/                 Versioned prompts
  schemas.ts               zod schemas + input limits
  access.ts, guard.ts, rateLimit.ts, securityHeaders.ts
  http.ts, errors.ts       Request parsing, safe error mapping, request logs
  layout.ts, merge.ts, storage.ts, export.ts, importMap.ts
proxy.ts                   Invite-code gate for pages and API
eval/                      Gold-fixture format, schema, fixtures
e2e/                       Playwright specs
```

## Limitations and next steps

- Maps are stored only in the browser (local storage). No accounts or server-side DB yet; export/import is the backup. Next: auth + Postgres, multiple maps.
- Recordings are capped at 15 minutes (4 MB). Longer memos would need direct-to-storage uploads and streaming transcription.
- Undo, a fix for PNG export of large maps, and an accessibility audit are on the list.
