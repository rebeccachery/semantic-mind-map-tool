# Semantic Audio Map
![Status](https://img.shields.io/badge/status-active-brightgreen)
![Stage](https://img.shields.io/badge/stage-prototype-orange)
![Input](https://img.shields.io/badge/input-voice%20memo-red)
![Output](https://img.shields.io/badge/output-editable%20mind%20map-blue)
![Framework](https://img.shields.io/badge/framework-Next.js%2016-black)
![Language](https://img.shields.io/badge/language-TypeScript-3178C6)
![AI](https://img.shields.io/badge/AI-Whisper%20%2B%20any%20OpenAI--compatible%20LLM-10A37F)
![Canvas](https://img.shields.io/badge/canvas-React%20Flow-purple)

A small Next.js prototype that turns a voice memo into an editable mind map.

1. Record audio in the browser (or upload an audio file).
2. The audio is transcribed with Whisper (Groq by default).
3. An LLM extracts the key ideas + relationships as a JSON graph.
4. The graph is rendered with [React Flow](https://reactflow.dev) so you can
   drag nodes around, double-click to rename, drag between handles to add
   connections, and select + Backspace to delete.

The current map is auto-saved to `localStorage` in your browser — refresh and
your work is still there. Record additional memos to **grow** the same map;
new ideas are merged in semantically and linked to related existing nodes.

## Stack

- Next.js 16 (App Router) + TypeScript
- Tailwind CSS v4
- `@xyflow/react` for the mind map canvas
- `openai` SDK against any OpenAI-compatible endpoint. Defaults: Groq,
  `whisper-large-v3` for transcription and `openai/gpt-oss-120b` with strict
  JSON-schema output for idea extraction. Models without strict schema
  support fall back to JSON mode plus local validation (zod).

## Getting started

You need Node.js 20.11+ and an API key for an OpenAI-compatible provider.
The defaults use [Groq](https://console.groq.com/keys), which has a free tier.

```bash
npm install
```

Copy the env template and add your key:

```bash
cp .env.example .env.local
# then set LLM_API_KEY=...
```

Everything else is optional. `.env.example` documents each setting:
`LLM_BASE_URL` / `LLM_MODEL` to switch provider or model, `STT_*` to use a
different provider for transcription, and `EXTRACT_PROMPT` / `MERGE_PROMPT`
to pick a prompt version.

Then run the dev server:

```bash
npm run dev
```

Open <http://localhost:3000>, click **Record**, speak for ~10–60 seconds, hit
**Stop**, then **Use this recording**. After a few seconds you should see your
mind map.

## Checks and tests

```bash
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm test            # Vitest unit tests for lib/ and eval/
npm run test:e2e    # Playwright smoke test (AI calls are mocked; no API key needed)
npm run eval:validate  # Check eval gold fixtures (see "Evals" below)
```

The first e2e run needs a browser: `npx playwright install chromium`. On macOS
12 and older, Playwright's bundled Chromium isn't supported — run against your
installed Chrome instead with `PW_CHANNEL=chrome npm run test:e2e`.

CI (`.github/workflows/ci.yml`) runs all of the above plus `npm audit` and
`next build` on every push to `main` and every pull request.

## Evals

The eval harness scores extraction against hand-checked gold maps. It's being
built in stages. So far:

- **One code path**: the API routes and the harness both call
  `extractMap()` (`lib/extract.ts`) and `extractMergeDelta()`
  (`lib/mergeExtract.ts`). A variant is just config:
  `<prompt>@<provider>:<model>`, e.g. `extract.v1@groq:openai/gpt-oss-120b`.
  Responses carry the variant in an `x-llm-variant` header.
- **Versioned prompts** live in `lib/prompts/`. Don't edit a published
  version. Copy it to a new id (`extract.v2`) and register it in
  `lib/prompts/index.ts`.
- **Gold fixtures** live in `eval/fixtures/<id>.json`. The format is in
  `eval/fixture.ts`, and `eval/fixture.schema.json` gives editors
  autocomplete. `npm run eval:validate` checks shape and semantics: unique
  ids, edges between known nodes, label collisions, and hallucination traps
  that collide with gold. After changing `eval/fixture.ts`, regenerate the
  schema with `npm run eval:validate -- --write-schema`.

Scoring, the runner and the CI gate come next.

## Editing the map

- **Rename**: double-click any node, type, press `Enter`.
- **Connect**: drag from the small dot at the bottom of one node to the dot at
  the top of another.
- **Delete**: select a node or edge and press `Backspace` or `Delete`.
- **Re-arrange**: drag nodes anywhere on the canvas.
- **New map**: click **New map** in the header to clear and start over.
- **Grow the map**: with a map open, record or upload another memo — new ideas
  are added and connected to the existing graph (duplicates are skipped).

## Project layout

```
app/
  page.tsx                  Main UI: orchestrates record -> transcribe -> extract/merge -> render
  api/transcribe/route.ts   POST audio -> { text } (thin wrapper over lib/transcribe.ts)
  api/extract/route.ts      POST text -> { nodes, edges } for the first memo (lib/extract.ts)
  api/merge/route.ts        POST text + existing map -> delta nodes/edges (lib/mergeExtract.ts)
components/
  Recorder.tsx              MediaRecorder + file upload
  MindMap.tsx               React Flow canvas
  EditableNode.tsx          Custom node with inline rename
lib/
  llm.ts                    Provider-agnostic LLM/STT config + clients (env-driven, Groq defaults)
  structured.ts             Structured JSON output: strict json_schema → json_object fallback + repair
  extract.ts                Transcript → map (prompt, call, post-processing)
  mergeExtract.ts           Transcript + existing map → delta
  transcribe.ts             Audio validation + transcription
  prompts/                  Versioned prompts (extract.v1, merge.v1)
  schemas.ts                zod schemas for requests and model output, input limits
  http.ts, errors.ts        Route helpers: JSON parsing, safe error mapping, request logs
  layout.ts                 Radial auto-layout for fresh maps
  merge.ts                  Graph merge, id prefixing, incremental layout
  storage.ts                localStorage helpers (+ memo history migration)
  types.ts                  Shared types
eval/
  fixture.ts                Gold fixture format + validator
  fixture.schema.json       Generated JSON Schema for editors
  fixtures/                 Gold fixtures
scripts/
  eval-validate.ts          npm run eval:validate
```

## Notes / known limitations

- Single-user, single-map prototype. There's no auth and no server-side DB.
- Audio and transcripts are sent to the configured AI provider (Groq by
  default); nothing else is stored remotely. Server logs record sizes,
  timings and model info, never transcript or audio content.
- Limits: transcripts up to 20,000 characters, audio up to 4 MB (under
  Vercel's ~4.5 MB request cap; raise `STT_MAX_BYTES` and
  `NEXT_PUBLIC_MAX_AUDIO_BYTES` on other hosts). The recorder uses a 32 kbps
  speech bitrate and stops at 15 minutes, which fits under 4 MB. Oversized
  files are rejected in the browser before upload.
- A notice under the recorder and the `/privacy` page say where audio goes.
  Review `app/privacy/page.tsx` before launch and add a contact address.
- Maps live only in the browser's local storage. If saving fails (storage
  full, private browsing), a warning suggests exporting. **Export → JSON**
  includes memo transcripts, and **Import** restores a map from that file.
- Security headers (CSP, `Permissions-Policy: microphone=(self)`, etc.) are
  set in `next.config.ts` via `lib/securityHeaders.ts`.

## Access and rate limits

- **Invite codes.** Set `ACCESS_CODES` (comma-separated) and `ACCESS_SECRET`
  (`openssl rand -base64 48`). Visitors enter a code at `/access` and get a
  signed, HttpOnly cookie for 30 days. `proxy.ts` sends visitors without a
  session to `/access`, and the AI routes check the session again themselves
  (`lib/guard.ts`). Remove a code to revoke everyone who used it; change the
  secret to sign everyone out. With no codes set the gate is off, which is
  the default locally and in CI.
- **Rate limits** (`lib/rateLimit.ts`, counters in Upstash Redis):
  - per session: 20 memos/hour and 60/day
  - per IP: double the per-session limits
  - whole app: 500 memos/day
  - sign-in: 10 attempts per IP every 15 minutes

  Override any of them with the `RATE_LIMIT_*` env vars. Without Upstash
  credentials an in-memory limiter is used, which is fine locally.
- **Fails closed on Vercel.** On production and preview deployments, a
  missing `ACCESS_CODES`/`ACCESS_SECRET` or missing Upstash credentials makes
  the app refuse visitors (503) instead of running open. The server log says
  which variable is missing. If Redis itself is unreachable, requests are
  allowed after a 2 s timeout so an outage doesn't take the app down.
- The e2e suite runs with the gate on and tight limits (see
  `playwright.config.ts`).
- Browser support for `MediaRecorder` with `audio/webm` is required for
  recording. Uploads accept any format Whisper supports (mp3, m4a, wav, etc.).
- For voice memos longer than ~5 minutes, transcription can take a while; the
  serverless `maxDuration` is set to 60s.

## Useful follow-ups

- Server-side persistence + auth.
- Streaming transcription for long-form content.
