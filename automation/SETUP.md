# Telegram bot setup (one time, about 20 minutes, all free)

What you get: send a job link to your own Telegram bot. About 1–2 minutes later it replies with:

- the tailored draft (.txt) and its ATS score;
- buttons to get the resume as a PDF or Word file (`YourName_Company.pdf` / `.docx`) in one of four templates, or to edit the draft in the app first.

```text
Telegram ──▶ Cloudflare Worker (worker/) ──▶ GitHub Action (.github/workflows/tailor.yml + automation/src/)
                 stores resume + drafts          reads the JD, tailors with Gemini, makes the PDF, replies in Telegram
```

You need: a Telegram account, a free Cloudflare account, a Gemini API key and Node.js 20+ on your PC.

## 1. Create the bot

1. In Telegram, open **@BotFather**, send `/newbot` and follow the steps. Copy the **bot token** (`123456:ABC...`).
2. Open your new bot and send it any message, for example `hi`.
3. In a browser, open `https://api.telegram.org/bot<TOKEN>/getUpdates`. Find `"chat":{"id":123456789` and copy that number. It's your **chat id**.

## 2. Get the other keys

- **Gemini key:** <https://aistudio.google.com/apikey>.
- **GitHub token:** GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate.
  Repository access: **Only select repositories → resume-tailor**. Permissions → Repository → **Contents: Read and write**.
  Set an expiry date and remember to renew the token before it expires.
- **Two random secrets:** run this twice and keep both values (call them `TG_SECRET` and `API_SECRET`):

  ```sh
  node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
  ```

## 3. Deploy the Cloudflare Worker

From the `worker` folder:

```sh
cd worker
npx wrangler login
npx wrangler kv namespace create RT
```

Paste the `id` it prints into `wrangler.toml` (replace `PASTE_KV_NAMESPACE_ID_HERE`). This id is not a secret. Then run these commands; each asks you to paste a value:

```sh
npx wrangler secret put TG_TOKEN          # bot token
npx wrangler secret put TG_SECRET         # random secret 1
npx wrangler secret put ALLOWED_CHAT_ID   # your chat id; for more users: 111,222 (the first is the owner)
npx wrangler secret put GH_TOKEN          # GitHub fine-grained token
npx wrangler secret put API_SECRET        # random secret 2
npx wrangler deploy
```

`deploy` prints your Worker URL, such as `https://resume-tailor-relay.<you>.workers.dev`. That's your **WORKER_URL**.

## 4. Connect Telegram to the Worker

```sh
curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -d "url=<WORKER_URL>/telegram" \
  -d "secret_token=<TG_SECRET>" \
  -d 'allowed_updates=["message","callback_query"]'
```

It should answer `"ok":true`. To check it later, use `https://api.telegram.org/bot<TOKEN>/getWebhookInfo`.

## 5. Add the GitHub secrets

GitHub repo → Settings → Secrets and variables → Actions → **New repository secret**:

| Name | Value |
| --- | --- |
| `GEMINI_API_KEY` | Gemini key |
| `TG_TOKEN` | bot token |
| `TG_CHAT_ID` | your chat id |
| `WORKER_URL` | Worker URL (no trailing slash) |
| `API_SECRET` | random secret 2 (same as in the Worker) |

Optional: under the **Variables** tab, add `GEMINI_MODEL` (default `gemini-flash-latest`).

## 6. Use it

1. Send the bot your resume as a **Word (.docx) file**, or `/resume` followed by your full resume text. Send `/myresume` to check how it was read.
2. Optional: send `/details` followed by true facts that aren't on your resume yet.
3. Send a job link. If the bot can't read the page (LinkedIn often blocks this), paste the job description text instead.
4. Read the draft, then do one of these:
   - tap **PDF · Modern / Executive / Minimal** to get `YourName_Company.pdf`;
   - tap **Edit in app** to edit in the web app and export there;
   - reply to the draft message with your corrected full text (or a .txt), then pick a template.
5. If the company name is missing, send `/company Google` before exporting.

To test without Telegram: open GitHub → **Actions** → **Tailor resume (Telegram bot)** → **Run workflow**, then paste a job link. The result arrives in Telegram.

## Privacy and limits

- **Your data:** your resume and drafts live in your Cloudflare KV, never in the repo. Drafts expire after 14 days.
  Anyone who has a draft's link can open that draft, because the 32-character id works as a password. Don't share those links.
- **Public logs:** this repo is public, so its Actions logs are public. The runner only logs step names, never resume or JD text. Keys are stored as secrets and GitHub hides them in logs.
- **Who can use the bot:** only your chat id. Messages from anyone else are ignored.
- **Free limits:** GitHub Actions has no minute limit on public repos. The Cloudflare free plan allows 100k requests and 1,000 KV writes a day. Gemini's free tier has per-minute limits: the bot waits and retries, then tells you to try later.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| The bot doesn't reply at all | Check `getWebhookInfo`. Its URL must end in `/telegram`, and `ALLOWED_CHAT_ID` must be your chat id. |
| "Could not start the GitHub workflow (401/403/404)" | The GitHub token is wrong or expired, or it lacks **Contents: Read and write** on this repo. |
| "Got it…" but nothing comes after | GitHub → Actions → open the latest run to see which step failed. |
| "Setup problem: the X secret is missing" | Add that secret in GitHub (step 5). |
| "I'm already working on that job" | The same link, JD or PDF button is still running. It's free again as soon as that run ends (at most 15 minutes). Different jobs run side by side. |
