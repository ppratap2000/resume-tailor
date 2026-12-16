# Resume Tailor

**Send a job link to a Telegram bot. About two minutes later you get a resume tailored to that job, scored against it, and exported as `YourName_Company.pdf` or `.docx`. It runs on free services and costs $0 a month.**

[Live web app](https://ppratap2000.github.io/resume-tailor/) · [Architecture](docs/ARCHITECTURE.md) · [Bot setup guide](automation/SETUP.md)

<!-- Demo video: drop the recording here, e.g. ![Demo](docs/demo.gif) or a YouTube/Loom link -->

---

## The problem

Applying for jobs well means rewriting your resume for each one, so the job's own keywords appear and the most relevant experience comes first. Done by hand, that takes 20–30 minutes per application. Generic AI chat tools speed it up, but they invent experience, lose formatting, and leave you copying text between tabs.

I wanted a workflow I could use from my phone:

1. Paste a job link.
2. Get a tailored draft that uses **only facts from my own resume**.
3. Review it.
4. Get a PDF that ATS (applicant tracking) systems can read, named `Name_Company.pdf`.

## What it does

| Step | What happens |
| --- | --- |
| **Read the job** | Fetches the job page, extracts the job description, title and company with AI. Falls back to Gemini's own URL reader, and as a last resort asks you to paste the text. |
| **Score** | A keyword-match score (0–100) of your resume against the job, shown before and after tailoring. It is an estimate of keyword coverage, not a real ATS. |
| **Check requirements** | Lists each requirement as met, partly met or missing, with a fix for each. |
| **Tailor** | Rewrites the resume around those requirements. It may reword and reorder, but never add skills or experience you didn't provide. Gaps are listed as "prepare for these in interviews". |
| **Review** | You read the draft first. Then you can edit it in the web app, reply in Telegram with your corrected text, or approve it. |
| **Export** | Builds a text-based PDF or a Word file in one of four templates, named `YourName_Company.pdf` / `.docx`. |

## Architecture

```mermaid
flowchart LR
    U([You]) -- job link / JD text --> TG[Telegram bot]
    TG -- webhook --> W[Cloudflare Worker<br/>relay + KV storage]
    W -- repository_dispatch --> GA[GitHub Actions<br/>Node job runner]
    GA -- read page --> J[Jina Reader]
    GA -- extract, check, tailor --> G[Gemini API]
    GA -- save draft --> W
    GA -- draft + score + buttons --> TG
    TG -- tap PDF or Word --> W
    W -- export job --> GA
    GA -- Name_Company.pdf / .docx --> TG
    TG -. Edit in app .-> APP[Web app<br/>GitHub Pages]
    APP -- load draft --> W
```

| Part | Role | Why this choice |
| --- | --- | --- |
| **Telegram bot** | Input and delivery from the phone | Free, needs no app of my own, supports files and inline buttons. |
| **Cloudflare Worker + KV** | Receives the webhook, starts jobs, stores the resume and drafts | Always on, answers in milliseconds, free tier is plenty. GitHub Actions can't receive webhooks itself. |
| **GitHub Actions** | Runs the heavy job: page reading, three AI calls, PDF and Word generation | Free compute with a full Node runtime, no server to maintain. |
| **Gemini API** | JD extraction, requirement check, tailoring | Free tier and JSON output mode. |
| **Web app (GitHub Pages)** | Full manual workflow and the review/edit screen | Static and free. Plain ES modules, no bundler. |
| **Shared core (`core/`)** | Scoring, prompts, parsing, templates, PDF and Word layout | One dependency-free codebase runs in the browser, in Node and in the Worker, so all three always agree. |
| **pdfmake** | PDF generation in both browser and Node | Produces real text PDFs, not images, so ATS software can parse them. |

## Project structure

```text
core/                 Shared domain logic: pure ES modules, no dependencies
  ats/                  keyword extraction and the 0-100 ATS score
  ai/                   prompts (the same ones in the web app and the bot)
  jobs/                 job-link normalizing and the page reader
  resume/               plain text -> typed blocks; file names
  templates/            one file per template + the registry
  render/               PDF (pdfmake definition) and Word (.docx) builders
  bot/                  Telegram export buttons, generated from the template registry
web/                  Static web app (GitHub Pages): index.html, css/, js/ modules
worker/src/           Cloudflare Worker: webhook, handlers, storage, per-chat locks
  bot/                  webhook, messages, commands, buttons
automation/src/       GitHub Actions runner
  clients/              Gemini (with fallback), Telegram, relay API: injectable for tests
  jobs/                 tailor and export
tests/                44 tests with node:test: unit + end to end with mocked services
scripts/              site build and a dev server
```

Each runtime is a thin adapter around `core/`. Services are passed in rather than imported, so every flow can be tested without network access. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Engineering challenges

**1. Resume data in a public repo.**
GitHub Actions is only free and unlimited on public repos, and their logs are public too.

- No private data in the repo: the resume, drafts and keys live in Cloudflare KV and encrypted secrets.
- The job script logs step names only, never resume or job text.
- Drafts expire after 14 days and are addressed by unguessable 128-bit ids.

**2. Locking the bot to allowed users.**

- The Worker rejects webhook calls that lack Telegram's secret header.
- It silently ignores every chat that isn't on the allowlist.
- Each chat has its own stored resume, and a chat can only export its own drafts.
- The Action's API secret is compared in constant time, so the check can't be timed.

**3. Duplicate and dropped jobs.**
In production I saw several runs start for one link, and some runs cancelled. There were two causes:

- Telegram re-delivers webhooks, and people double-tap buttons.
- GitHub's shared concurrency group cancels waiting runs.

Fixes:

- Each Telegram update is processed once.
- Each job gets a key from its normalized URL. LinkedIn's three link formats map to the same job id.
- A repeat of the same job is answered with "already working on it". The key is released when the run ends, including failed runs.
- Each job has its own concurrency group, so different jobs run in parallel.

**4. AI provider overload.**
The free Gemini tier returns 503 "overloaded" errors at peak times. The first version retried with long waits and went silent for 9 minutes. Now:

- it alternates with a lighter model and uses short waits;
- it tells you in Telegram when it's still trying;
- it reports "busy" honestly instead of blaming the job page.

**5. LinkedIn blocks page readers.**
Fetching a job page works in layers:

1. A reader service, with detection of login-wall pages.
2. Then Gemini's own URL tool.
3. Then a clear request to paste the text.

The web app also has a bookmarklet that sends the job text from your own logged-in browser.

**6. PDFs that ATS software can't read.**
The first PDFs looked right, but text extracted from them read "workfows" and "ofcers". The font was merging "fi" and "fl" into single ligature glyphs. Turning ligatures off made every word extract correctly, and I verified this by extracting the text of the generated PDFs.

**7. Word resumes without a library.**
The Worker reads `.docx` files directly:

- it opens the zip with the built-in `DecompressionStream`;
- it converts `document.xml` to text, keeping bullet points;
- the Worker needs no npm dependencies.

## Testing

`npm test` runs 44 tests with Node's built-in test runner. CI runs them on every push, builds the web app and bundles the Worker.

- **Core:** keyword matching with synonyms, scoring, resume parsing, file names, LinkedIn link forms, and every template rendered as PDF and as Word. Each Word file is read back with the Worker's own `.docx` reader.
- **Runner, end to end:** link → draft → buttons, pasted JDs, blocked pages, missing resume, and real PDF and Word exports. Gemini, Telegram and the relay are mocked at the HTTP level.
- **Gemini client:** 503 fallback between models, a single "still trying" notice, giving up cleanly, and dropping a missing model.
- **Worker, end to end:** the real router, handlers and `Locks` Durable Object on in-memory storage. It covers webhook auth, strangers, per-chat profiles and the legacy-data fallback, Word uploads, duplicate and re-delivered jobs, failed dispatches, split pastes, draft ownership, edits and CORS.

When I split the old single-file version into modules, I compared the new code's output with the old code's for every template, the parser, the scores and the prompts. They were identical.

## Known limits

- Built for a small, invited group: an allowlist of Telegram chats, each with its own storage and its own lock object. A public product would also need sign-up, billing and a job queue with rate limits.
- The free Gemini tier has rate limits and isn't meant for other people's personal data. A paid API would be needed for a public product.
- GitHub Actions adds 20–60 seconds of start-up time per job.
- The ATS score is a keyword heuristic, not a vendor's ATS.

## Tech

JavaScript ES modules (browser, Node 20 and Workers), Cloudflare Workers + KV + Durable Objects, GitHub Actions, Telegram Bot API, Gemini API, pdfmake, JSZip, pdf.js, mammoth.js, GitHub Pages, node:test.

## Run it yourself

- **Web app:** open the [live app](https://ppratap2000.github.io/resume-tailor/), add a Gemini key, upload your resume and paste a job link.
- **Telegram bot:** about 20 minutes of one-time setup. See [automation/SETUP.md](automation/SETUP.md).
- **Develop:** `npm install`, then `npm test`, and `npm run dev` to serve the web app at http://localhost:8080.

## License

Copyright (c) 2026 Pranav Pratap. All rights reserved. The code is visible for reference only: you may not use, copy, modify, host or sell it without written permission. See [LICENSE](LICENSE).
