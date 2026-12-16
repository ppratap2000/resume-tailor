# Architecture

Resume Tailor has three runtimes that share one core:

| Runtime | Where it runs | Job |
| --- | --- | --- |
| **Web app** (`web/`) | Browser, from GitHub Pages | The full manual flow: upload, score, check, tailor, edit, export. |
| **Relay** (`worker/src/`) | Cloudflare Worker | Telegram webhook, storage (KV), job locks (Durable Objects), and starting runs on GitHub Actions. |
| **Runner** (`automation/src/`) | GitHub Actions, Node 20 | The slow work: reading the job page, three Gemini calls, building PDF and Word files. |
| **Core** (`core/`) | All three | Scoring, prompts, parsing, templates, and PDF and Word layout. |

## Why it's split this way

- **A Worker answers fast but can't run long jobs.** GitHub Actions can run long jobs but can't receive webhooks. So the Worker takes the message, answers Telegram within milliseconds, and starts a run with `repository_dispatch`.
- **One core, three runtimes.** `core/` is plain ES modules with no dependencies and no I/O, apart from `readPage`, whose `fetch` can be swapped out. The browser loads it as is, Node imports it, and Wrangler bundles it into the Worker. The score you see in the web app is the same score the bot reports, and a PDF from the app matches one from the bot.
- **Thin adapters.** Each runtime only wires inputs and outputs to the core: the DOM in `web/js/`, KV, Durable Objects and Telegram in `worker/src/`, and environment variables and HTTP clients in `automation/src/`.

## Request flow

```mermaid
sequenceDiagram
    participant U as You (Telegram)
    participant W as Worker
    participant L as Locks (Durable Object, per chat)
    participant G as GitHub Actions runner
    participant AI as Gemini

    U->>W: job link
    W->>L: claim update id (drop re-deliveries)
    W->>L: claim job key (drop repeats)
    W->>G: repository_dispatch "tailor" {url, chat, key}
    W-->>U: "Got it, about 1–2 minutes"
    G->>W: GET /resume?chat, /details?chat
    G->>AI: extract JD, check requirements, tailor
    G->>W: POST /draft
    G-->>U: draft .txt + score + 8 export buttons
    G->>W: DELETE /job/key?chat (always, even on failure)
    U->>W: tap "📝 Word Compact"
    W->>G: repository_dispatch "export" {id, theme, format}
    G-->>U: Name_Company.docx
```

## Modules

### `core/`

| Module | Exports |
| --- | --- |
| `ats/keywords.js` | `keywords(jd)`: weighted terms from a JD. `has(text, term)`: whole-word match with synonyms. |
| `ats/score.js` | `total(resume, kws)`: a 0–100 score from keyword match (50%), sections and format (20%), impact (15%), and contact and length (15%). |
| `ai/prompts.js` | `factsText`, `analysePrompt`, `tailorPrompt`, `EXTRACT`. The rules against inventing anything live here. |
| `jobs/url.js` | `normUrl`: one canonical URL per posting. `jobKey`: one de-duplication key per job, the same for every LinkedIn link form. |
| `resume/parse.js` | `parseResume(text)`: typed blocks (`name`, `headline`, `contact`, `head`, `role`, `skill`, `bullet`, `text`). All renderers draw from these. |
| `templates/` | One file per template, plus `index.js` (the registry: `THEMES`, `TEMPLATE_IDS`, `getTemplate`). |
| `render/pdf.js` | `buildPdf(text, template)`: a pdfmake document definition, text-based with ligatures off so ATS software can read it. |
| `render/docx.js` | `buildDocx(text, JSZip, template)`: Word XML written by hand. JSZip is passed in. |
| `bot/buttons.js` | `exportKeyboard`, `parseExportButton`, `editLink`: export buttons generated from the template registry. |

### `worker/src/`

| Module | Job |
| --- | --- |
| `index.js` | Router and the private API (Bearer `API_SECRET`, compared in constant time). |
| `bot/webhook.js` | Checks the secret header and the allowlist, handles each update once, and answers before doing the work (`ctx.waitUntil`). |
| `bot/messages.js` | Files, commands, links, split pastes and edited drafts. |
| `bot/commands.js` | `/resume`, `/details`, `/myresume`, `/company`, help. |
| `bot/buttons.js` | Export button taps. |
| `store.js` | KV access: profiles per chat, and drafts with an ownership check. |
| `locks.js` | The `Locks` Durable Object (claim, release, paste buffer) and its client. |
| `jobs.js` | Job keys and `repository_dispatch`. Frees the lock if GitHub refuses the dispatch. |
| `docx-text.js` | `.docx` to text using the built-in `DecompressionStream`. The Worker has no npm dependencies. |

### `automation/src/`

| Module | Job |
| --- | --- |
| `index.js` | Entry point: builds services from `config.js`, runs the event, reports errors to the chat and always frees the job lock. |
| `clients/gemini.js` | On 503 or 429, switches to the other model with short waits, sends one "still trying" notice, then raises `BusyError`. |
| `clients/telegram.js`, `clients/relay.js` | Thin HTTP clients. |
| `jobs/tailor.js`, `jobs/export.js` | The two jobs. They depend only on the services passed in. |
| `render.js` | PDF bytes with pdfmake and Word bytes with JSZip. |

## Storage

| Where | Key | Value | Lifetime |
| --- | --- | --- | --- |
| KV | `resume:<chat>`, `details:<chat>` | base resume, extra true facts | until replaced |
| KV | `resume`, `details` | the owner's data from before multi-user support, read only for the owner | until replaced |
| KV | `draft:<id>` | draft JSON (resume, JD, scores, company, chat) | 14 days |
| KV | `last:<chat>` | id of the chat's latest draft | 14 days |
| Durable Object `chat:<chat>` | `upd:<update_id>` | an update was handled | 1 hour |
| Durable Object `chat:<chat>` | `job:<type>-<hash>` | a job is running | until released, at most 15 min |
| Durable Object `chat:<chat>` | `paste:<chat>` | pieces of a split paste | about 10 s |

Draft ids are 128-bit random values. Nothing private is committed to the repo or printed in Actions logs.

## Scaling

- **More users:** set `ALLOWED_CHAT_ID` to a comma-separated list. Each chat has its own profile, its own drafts and its own Durable Object, so users never wait on each other's locks.
- **Parallel jobs:** each job has its own GitHub concurrency group (`tailor-bot-<key>`), so different jobs run side by side and never cancel each other.
- **Idempotency:** Telegram re-deliveries and double taps are absorbed by Durable Object locks, which are strongly consistent. KV isn't, so it's not used for locks.
- **Next steps for a public product:** a queue in front of the runner (Cloudflare Queues) with per-user rate limits, sign-up instead of an allowlist, and a paid AI tier.

## Extending

**Add a template:** create `core/templates/<name>.js` (copy one and change the colours and sizes) and list it in `core/templates/index.js`. The web app, the PDF and Word renderers and the Telegram buttons pick it up automatically. The template tests run against it too.

**Add a bot command:** add a function to `COMMANDS` in `worker/src/bot/commands.js`.

**Change the AI provider:** replace `automation/src/clients/gemini.js` with a client that has the same `generate` and `json` methods.

## Testing

`npm test` runs `tests/*.test.js` with `node:test`. There's no test framework to install and no network access.

- `tests/helpers/fake-fetch.js`: a `fetch` stand-in that routes by URL and records calls.
- `tests/helpers/worker-env.js`: in-memory KV, plus a Durable Object namespace that runs the real `Locks` class.
- CI (`.github/workflows/ci.yml`) runs the tests, builds the site and does a dry-run bundle of the Worker.
