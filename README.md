# stonks

Three stock-trading bots and a website to watch them, all running online so
your computer can be off.

| Bot | What it does | When it trades |
| --- | --- | --- |
| **Monthly** | Copies stocks members of Congress disclosed buying in the last 30 days (equal amounts, up to 10). Without a Quiver key it uses a backup plan: the 10 strongest large caps of the past year. | First trading day of each month |
| **Weekly** | Momentum: holds the 5 large caps with the biggest 3-month gain that are still above their 50-day average. | First trading day of each week |
| **Daily** | Day trading: after the first 30 minutes, buys stocks that break above their morning high, with a stop-loss and take-profit at the broker. Sells everything 30 minutes before the close. | Checks every 15 minutes while the market is open |

The monthly and weekly bots invest only 50% when the S&P 500 is below its
200-day average. The daily bot stops for the day after a 2% loss. All numbers
are in `bots/config.py`, and the stock lists are in `bots/core/universe.py`.

> **Paper trading only by default.** The bots trade fake money in Alpaca's
> paper accounts. Switching to real money takes a deliberate extra step (see
> the end). This is a learning project, not financial advice.

## How it fits together

```
GitHub Actions (free, on a schedule)            Vercel (free)
┌──────────────────────────────┐          ┌─────────────────────────────┐
│ monthly / weekly / daily bot │──trades─▶│ Alpaca paper account(s)     │
│ python -m bots.run <bot>     │          └─────────────────────────────┘
│ saves data/<bot>.json ───────┼─▶ `data` branch ◀── website reads it
└──────────────────────────────┘                     website also gets live
                                                     prices from Alpaca
```

- **Why not run the bots on Vercel?** Vercel's free plan only allows scheduled
  jobs once a day, which is too slow for the daily bot. GitHub Actions can run
  every 15 minutes for free.
- **The website** is plain HTML/CSS/JS in `public/` plus small serverless
  functions in `api/`. No build step and no npm packages.

## Setup (about 30 minutes)

### 1. Get Alpaca paper trading keys

1. Sign up at [alpaca.markets](https://alpaca.markets). A paper-only account
   just needs an email.
2. In the dashboard, switch to your **Paper** account and generate API keys.
   Copy the key and secret somewhere safe; the secret is shown only once.
3. **Recommended:** give each bot its own paper account, so their money and
   results don't mix. Use the account switcher in Alpaca's dashboard to create
   more paper accounts and get keys for each. If you only use one account, the
   bots share its money and can trip over each other's positions.

### 2. Put this code in your repo

From inside this folder:

```bash
git init -b main            # skip if it's already a git repo
git remote add origin https://github.com/luca-anthony/stonks.git
git add .
git commit -m "Bots and dashboard"
git push -u origin main
```

If the push is rejected because GitHub already made a first commit (like a
README), run `git pull origin main --allow-unrelated-histories --no-edit` and
push again.

If you'd rather upload in the browser: on macOS the `.github` folder is hidden
in Finder (press `Cmd+Shift+.` to show it). It has to be uploaded too, or the
bots won't run.

### 3. Add your keys to GitHub

Repo → **Settings → Secrets and variables → Actions → New repository secret**.

| Secret | Needed? |
| --- | --- |
| `ALPACA_API_KEY_MONTHLY` / `ALPACA_API_SECRET_MONTHLY` | One pair per bot (recommended) |
| `ALPACA_API_KEY_WEEKLY` / `ALPACA_API_SECRET_WEEKLY` | |
| `ALPACA_API_KEY_DAILY` / `ALPACA_API_SECRET_DAILY` | |
| `ALPACA_API_KEY` / `ALPACA_API_SECRET` | Or this single shared pair instead |
| `QUIVER_API_KEY` | Optional, for Congress data ($30/month Hobbyist plan) |

### 4. Start the bots

Go to the **Actions** tab. If GitHub asks, enable workflows. Open
**Daily bot → Run workflow** to test it once, and do the same for the other
two. After that they run on their own schedules. Each run saves its status to
the `data` branch.

If a run fails with a permission error when saving: **Settings → Actions →
General → Workflow permissions → Read and write permissions**.

### 5. Put the website on Vercel

1. At [vercel.com](https://vercel.com), choose **Add New → Project** and import
   `luca-anthony/stonks`.
2. Framework preset: **Other**. Leave the build command empty. `vercel.json`
   already sets the output folder to `public`.
3. Add **Environment Variables**:
   - `ALPACA_API_KEY` and `ALPACA_API_SECRET`: any one of your paper keys (used
     for stock prices and search).
   - `GITHUB_TOKEN`: **only if the repo is private**. Create a fine-grained
     token at GitHub → Settings → Developer settings → Personal access tokens,
     limited to this repo with **Contents: Read-only**.
4. Deploy. Every push to `main` redeploys the site. Bot data updates don't
   trigger redeploys; the site reads them live.

Until keys and bot data exist, the site shows clearly labelled **demo data**.

## Running things on your computer

```bash
cp .env.example .env           # fill in your keys
pip install -r requirements.txt
python -m bots.run daily       # run a bot once (writes data/daily.json)
python -m pytest tests         # run the tests (fake broker, no real orders)

LOCAL_DATA_DIR=./data node scripts/dev-server.js   # website at http://localhost:3000
```

## Good to know

- **GitHub Actions minutes:** public repos run free. Private repos on a free
  GitHub plan get a monthly allowance; these bots use roughly 750 minutes a
  month, mostly from the daily bot. Making the repo public doesn't expose your
  keys (secrets stay hidden), but your code and bot results become visible.
- **Scheduled runs can start late.** GitHub sometimes delays scheduled jobs by
  several minutes. That's why the daily bot flattens 30 minutes before the
  close and keeps its stop-loss and take-profit at the broker.
- **Congress data is slow.** Members have up to 45 days to disclose trades. The
  monthly bot uses the date a trade became public, never the trade date.
- **Day-trading rules changed in 2026.** FINRA replaced the old "pattern day
  trader" rule (and its $25,000 minimum) with new intraday margin standards,
  effective June 4, 2026. Check your broker's current rules before trading
  real money.
- **Beat the index or don't bother.** Each bot page compares the bot against the
  S&P 500 over the same period. If a bot can't beat that on paper for months,
  an index fund is the better choice.

## Going live (don't rush this)

Live trading stays off unless you add a GitHub secret named `ALPACA_LIVE` set
to the exact phrase in `bots/core/alpaca.py` **and** swap the keys for live
ones. Watch the bots on paper for a few months first, and use only money you
can afford to lose.

## Ideas for later

- **Backtesting:** replay each strategy over past years before trusting it.
- **AI models:** a good first job for free cloud models (Gemini, Groq,
  OpenRouter) is writing a plain-English daily summary of what each bot did,
  or flagging news about stocks it holds. Keep the buy/sell decisions in code
  you can test.
