# Run your own copy

This guide takes you from zero to your own fantasy league app, free, in about 30 minutes. No coding needed, but you'll copy and paste a few commands.

You'll set up:

1. **Supabase** (free): the database and sign-in.
2. **Vercel** (free): hosts the website.
3. Optional extras: Google sign-in, an email sender, push notifications, AI recaps.

> The first account created on a new copy becomes its **admin**. Create your own account first.

---

## 1. Get the code

Fork this repository on GitHub (button at the top right), then clone your fork:

```bash
git clone https://github.com/<your-username>/TheUltimateFantasyApp.git
cd TheUltimateFantasyApp
```

Install [Node.js](https://nodejs.org) (version 22 or newer) and pnpm:

```bash
corepack enable
pnpm install
```

## 2. Create a Supabase project

1. Sign up at [supabase.com](https://supabase.com) and click **New project**. Pick any name and a strong database password (save it).
2. When it's ready, open **Project Settings > API Keys** and copy:
   - the **Project URL**
   - the **publishable key** (`sb_publishable_…`)
   - the **secret key** (`sb_secret_…`). Keep this private.
3. Link your copy of the code to the project and create all the tables. The project ref is the part of the URL before `.supabase.co`:

```bash
pnpm exec supabase login
pnpm exec supabase link --project-ref <your-project-ref>
pnpm db:push
```

`db:push` applies every file in `supabase/migrations/`, including all security rules. Run it again whenever you pull new versions of the code.

4. In Supabase, open **Authentication > URL Configuration** and set:
   - **Site URL**: your app's URL (for example `https://my-league.vercel.app`; you'll get it in step 3. You can come back and fill it in.)
   - **Redirect URLs**: add `https://<your-app-url>/auth/callback`

## 3. Deploy to Vercel

1. Sign up at [vercel.com](https://vercel.com) with your GitHub account.
2. Click **Add New > Project** and import your fork.
3. Under **Environment Variables**, add at least these (see `.env.example` for every option):

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL from step 2 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key |
| `SUPABASE_SECRET_KEY` | secret key |
| `NEXT_PUBLIC_SITE_URL` | your Vercel URL, e.g. `https://my-league.vercel.app` |
| `NEXT_PUBLIC_APP_NAME` | your app's name (optional) |
| `CRON_SECRET` | a long random string: run `openssl rand -hex 32` |

4. Click **Deploy**. Open the URL, create your account (you become the admin), and you're live.

Prefer the command line? `pnpm dlx vercel` then `pnpm dlx vercel --prod`.

### Turn on NFL data syncing

The app pulls players, the schedule and stats on a schedule run by your database (Supabase pg_cron), because Vercel's free cron only runs once a day.

1. In Supabase, open **Database > Extensions** and enable **pg_cron** and **pg_net**.
2. Open the **SQL Editor** and run, with your own URL and the same `CRON_SECRET` you gave Vercel:

   ```sql
   select private.configure_jobs('https://my-league.vercel.app', 'paste-your-CRON_SECRET');
   ```

   Your secret is stored in Supabase Vault. Run it again any time you change the URL or secret. `select private.unschedule_jobs();` stops everything.
3. Fill the database right away instead of waiting for the schedule. From your computer (with `.env.local` pointing at your project):

   ```bash
   pnpm sync:nfl all
   ```

   Or call one job: `curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://my-league.vercel.app/api/jobs/players`.

The admin screen in the app shows when each job last ran and whether it worked.

| Job | When (UTC) | What |
| --- | --- | --- |
| players | daily 09:15 | player list and injuries from Sleeper |
| schedule | every 6 hours | schedule and final scores from nflverse |
| gameday | every 10 min in game windows | game status and scores |
| stats | daily 10:30 and 13:30 | box scores from nflverse (they publish overnight) |
| projections | daily 14:00 | in-house projections for the current week |
| score | after `stats` and every `gameday` run | league scores: freezes each week's lineups at the first kickoff, updates projected totals, and marks a week final once every game is final **and** its box score has arrived |

To rescore a week in every league (say, after a stat correction): `pnpm sync:nfl score --week 7`.

### Try it with a demo league

Want to see lineups, matchups and standings before your friends join? Sign up and finish onboarding first (the first account becomes the admin), then:

```bash
pnpm sync:nfl players             # or: STATS_PROVIDER=fixture pnpm sync:nfl all  (offline, made-up data)
pnpm seed:demo --teams 10         # you + 9 fake managers, drafted rosters, a schedule
pnpm replay --through 8           # pull box scores and score weeks 1-8
```

The fake managers use `@example.test` addresses and can't sign in. Delete the demo league from its settings page when you're done.

## 4. Optional extras

### Email that actually arrives (recommended)

Supabase's built-in email sender only sends a few emails per hour, which isn't enough for sign-up confirmations and password resets. Use a free SMTP provider such as [Resend](https://resend.com) (free tier) and enter its details in Supabase under **Authentication > Emails > SMTP Settings**.

For a small private group you can instead turn off **Confirm email** under **Authentication > Sign In / Providers > Email**.

### Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com), create an **OAuth client ID** (type: Web application).
2. Add the authorized redirect URI shown in Supabase under **Authentication > Sign In / Providers > Google**.
3. Paste the client ID and secret into that Supabase screen and enable it.
4. In Vercel, set `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED=true` and redeploy.

### Branding

Set `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_ACCENT` (a hex color), `NEXT_PUBLIC_APP_LOGO_URL` and `NEXT_PUBLIC_APP_CURRENCY_NAME` in Vercel, or change them any time on the in-app **Profile > Instance settings** screen (admin only).

### Push notifications, AI recaps, paid live stats

These arrive in later versions and are described in `.env.example`. All of them are optional: the app works without them.

---

## Local development (for contributors)

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) running. On a Mac with Homebrew:

```bash
brew install --cask docker   # then open Docker Desktop once
pnpm db:start                # starts Postgres, Auth, Realtime and Studio locally
cp .env.example .env.local
```

`db:start` prints an API URL, a publishable key and a secret key. Put them in `.env.local`, then:

```bash
pnpm dev                     # http://localhost:3000
```

Useful commands:

| Command | What it does |
| --- | --- |
| `pnpm db:reset` | Wipes the local database and re-applies all migrations |
| `pnpm db:types` | Regenerates TypeScript types from the local schema |
| `pnpm check` | Lint, typecheck and all tests (no Docker needed) |
| `pnpm db:stop` | Stops the local Supabase containers |

Local emails (confirmations, password resets) appear in the Mailpit inbox at http://127.0.0.1:54324.

## Free tier notes

- Supabase pauses free projects after about a week with no activity. That won't happen during the season, but it can in the off-season. Restore it from the dashboard (your data is kept), or upgrade to Pro to avoid pausing.
- Vercel's free plan is for personal, non-commercial use, which fits a friend league.
