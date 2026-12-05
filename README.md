# Resume Tailor

**Send a job link to a Telegram bot. About two minutes later you get a resume tailored to that job, scored against it, and exported as `YourName_Company.pdf`. It runs on free services and costs $0 a month.**

[Live web app](https://ppratap2000.github.io/resume-tailor/) · [Bot setup guide](automation/SETUP.md)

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
| **Export** | Builds a text-based PDF (three templates) named `YourName_Company.pdf`. |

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
    TG -- tap PDF --> W
    W -- export job --> GA
    GA -- Name_Company.pdf --> TG
    TG -. Edit in app .-> APP[Web app<br/>GitHub Pages]
    APP -- load draft --> W
```

| Part | Role | Why this choice |
| --- | --- | --- |
| **Telegram bot** | Input and delivery from the phone | Free, needs no app of my own, supports files and inline buttons. |
| **Cloudflare Worker + KV** | Receives the webhook, starts jobs, stores the resume and drafts | Always on, answers in milliseconds, free tier is plenty. GitHub Actions can't receive webhooks itself. |
| **GitHub Actions** | Runs the heavy job: page reading, three AI calls, PDF generation | Free compute with a full Node runtime, no server to maintain. |
| **Gemini API** | JD extraction, requirement check, tailoring | Free tier and JSON output mode. |
| **Web app (GitHub Pages)** | Full manual workflow and the review/edit screen | Static and free. The same `core.js` logic runs in the browser and in the Action. |
| **pdfmake** | PDF generation in both browser and Node | Produces real text PDFs, not images, so ATS software can parse them. |

## Engineering challenges

**1. Resume data in a public repo.**
GitHub Actions is only free and unlimited on public repos, and their logs are public too.

- No private data in the repo: the resume, drafts and keys live in Cloudflare KV and encrypted secrets.
- The job script logs step names only, never resume or job text.
- Drafts expire after 14 days and are addressed by unguessable 128-bit ids.

**2. Locking the bot to one owner.**

- The Worker rejects webhook calls that lack Telegram's secret header.
- It silently ignores every chat except the owner's.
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

I test end to end with mocked Telegram, GitHub and Gemini endpoints. The tests cover:

- webhook authentication and stranger chats;
- saving a resume from `.docx` and from text;
- link → draft → PDF;
- edits sent as Telegram replies, expired drafts and missing resumes;
- AI overload with model fallback;
- duplicate and parallel jobs;
- extracting text from the generated PDFs.

The web app's draft flow is tested in jsdom.

## Known limits

- Built for one user. Accounts and billing would need a real backend: a queue, a database and per-user storage.
- The free Gemini tier has rate limits and isn't meant for other people's personal data. A paid API would be needed for a public product.
- GitHub Actions adds 20–60 seconds of start-up time per job.
- The ATS score is a keyword heuristic, not a vendor's ATS.

## Tech

JavaScript (browser + Node 20), Cloudflare Workers + KV, GitHub Actions, Telegram Bot API, Gemini API, pdfmake, pdf.js, mammoth.js, JSZip, GitHub Pages.

## Run it yourself

- **Web app:** open the [live app](https://ppratap2000.github.io/resume-tailor/), add a Gemini key, upload your resume and paste a job link.
- **Telegram bot:** about 20 minutes of one-time setup. See [automation/SETUP.md](automation/SETUP.md).

## License

Copyright (c) 2026 Pranav Pratap. All rights reserved. The code is visible for reference only: you may not use, copy, modify, host or sell it without written permission. See [LICENSE](LICENSE).
