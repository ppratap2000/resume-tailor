# resume-tailor

Tailor your resume to any job in a few clicks, then export it as a PDF named `YourName_Company.pdf`.

Live app: <https://ppratap2000.github.io/resume-tailor/>

## Workflow

1. **Your data (one time):** upload or paste your base resume. It's saved in your browser and reused for every job.
2. **Job description:** paste the job link (LinkedIn or any job page) and click **Fetch JD**. The app reads the page, picks out the JD and fills in the company name. You can also paste the JD text yourself.
3. With **Tailor my resume automatically** ticked, the app scores your resume, checks each requirement and writes the tailored resume.
4. **Review:** read and edit the tailored text, pick a template, then tick **I've read every line**.
5. **Export PDF:** downloads `YourName_Company.pdf`, a text-based PDF that ATS systems can read. Word and .txt downloads use the same name.

## Telegram bot (automated)

Send a job link to your own Telegram bot and get back a tailored draft with its ATS score. Then tap a button to get `YourName_Company.pdf`, or edit the draft first. It runs on free tools: Telegram, a Cloudflare Worker and GitHub Actions. Setup: [automation/SETUP.md](automation/SETUP.md).

## LinkedIn bookmarklet

LinkedIn often blocks automatic page reading. If it does:

1. In step 2, open **LinkedIn blocked? Use the bookmarklet** and drag the **→ Resume Tailor** link to your bookmarks bar.
2. Open a job on LinkedIn while signed in and click the bookmark. The app opens with the JD and company filled in.

## Free tools used

| Purpose | Tool |
| --- | --- |
| Hosting | GitHub Pages |
| Bot automation | Telegram Bot API, Cloudflare Workers + KV, GitHub Actions |
| Reading job pages | [Jina Reader](https://jina.ai/reader) (`r.jina.ai`, free, no key) |
| Fallback page reading | Gemini API `url_context` tool (free tier) |
| AI (JD extraction, scoring, tailoring) | Claude (built in, when opened inside Claude) or Google Gemini free tier ([get a key](https://aistudio.google.com/apikey)) |
| PDF export | [pdfmake](https://pdfmake.github.io/) |
| Word export | JSZip |
| Reading uploaded resumes | pdf.js, mammoth.js |

Your data stays in your browser. It is sent out only to read a job page (Jina or Gemini) and to run the AI steps.

## License

Copyright (c) 2026 Pranav Pratap. All rights reserved. The code is visible for reference only: you may not use, copy, modify, host or sell it without written permission. See [LICENSE](LICENSE).
