<div align="center">

# The Ultimate Fantasy App

**Fantasy football for your friend group, on your own server.**
Everything you'd expect from the big apps, plus trash talk, real insights and fake-coin picks. Free, open source, and safe for teens.

[Run your own copy](docs/SELF_HOSTING.md) · [How it works](docs/ARCHITECTURE.md) · [Safety](docs/SAFETY.md) · [Contribute](CONTRIBUTING.md)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fneelkapoor0%2FTheUltimateFantasyApp&env=NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,SUPABASE_SECRET_KEY,NEXT_PUBLIC_SITE_URL,CRON_SECRET&envDescription=See%20docs%2FSELF_HOSTING.md%20for%20where%20to%20find%20each%20value&envLink=https%3A%2F%2Fgithub.com%2Fneelkapoor0%2FTheUltimateFantasyApp%2Fblob%2Fmain%2Fdocs%2FSELF_HOSTING.md)

</div>

<p align="center">
  <img src="docs/screenshots/landing.png" alt="Landing page" width="260" />
  <img src="docs/screenshots/signup.png" alt="Sign-up birthday question" width="260" />
  <img src="docs/screenshots/login.png" alt="Sign in" width="260" />
</p>

## Why

Big fantasy apps are bland, full of ads, and push sportsbook promos. This one is yours: you run it for your friends, you set every rule, and it's built to be fun and competitive without real money.

## Features

**Available now**

- 📱 Installable phone app (PWA): add it to your home screen, works on desktop too
- 🔐 Sign in with email and password or Google
- 🛡️ 13+ age check before any account is created, with teen protections built in
- 🎨 Your instance, your brand: app name, logo, accent color and coin name, set by env vars or an admin screen
- 👑 The first account on a new instance becomes its admin
- 🏆 Leagues of 4 to 16 teams: create, invite by link or code, co-commissioners, co-managers, replace a manager, archive, delete
- 🏈 Real NFL players, schedule and stats synced on a schedule from free sources, with player cards and in-house projections
- 📋 Rosters and weekly lineups with a best-lineup button; each player locks at their own game's kickoff, enforced by the database
- 🆚 Matchups side by side, a scoreboard and standings with your league's tiebreakers; scores turn final once every box score is in
- 🔁 Free agents and waivers (rolling priority or bidding with fake waiver coins), claims you can reorder, drops that go to waivers, and a commissioner "run waivers now"
- 🤝 Trades with notes, counter-offers, league veto votes or commissioner review, a trade deadline and a projected-points fairness hint
- ⚡ A live snake or linear draft room: pick timer, queues, autopick, autopilot for absent managers, commissioner pause / undo, an offline mode and a recap
- 📺 A "Sunday Night Broadcast" look: score bugs, a league ticker, win chance and booth-style commentary (teen-safe, no gambling words)
- 🧪 `pnpm seed:demo` builds a demo league of fake managers, and `pnpm replay` scores past weeks, so you can try it all on last season
- ⚙️ Every rule editable in the app: scoring (presets, every stat, bonuses, defense tiers), roster slots, waivers (rolling or bidding with waiver coins), trades (review period, veto votes, deadline), playoffs, draft and fun settings, with a change history

**On the way** (see the [roadmap](#roadmap))

- 💬 League and draft chat, with moderation
- 📊 Playoffs and league history
- 📈 Insights: luck index, points left on the bench, playoff chances, power rankings, rivalries
- 🪙 Coin picks with fake coins (no real money, ever), friendly challenges, weekly awards, badges and an end-of-season Wrapped
- 🤖 Optional AI recaps and roasts (kid-friendly, bring your own Anthropic key)
- 🔔 Push notifications for trades, waivers and lineup problems

## Free by default

| Need | Provider | Cost |
| --- | --- | --- |
| Hosting | Vercel | Free |
| Database, sign-in, realtime | Supabase | Free |
| NFL players, schedule, stats | Sleeper public API + nflverse | Free |
| Live in-game player stats | Tank01 (optional) | Paid, off by default |
| AI recaps | Anthropic (optional) | Pay as you go, off by default |

On the free setup, game scores update about every 5 minutes on game days and fantasy points become final overnight. See [docs/PROVIDERS.md](docs/PROVIDERS.md).

## Quick start (local)

```bash
pnpm install
pnpm db:start                # local Supabase (needs Docker Desktop)
cp .env.example .env.local   # paste the keys db:start printed
pnpm dev                     # http://localhost:3000
```

To try it on your phone, run `pnpm dev:lan` and open `http://<your-computer's-LAN-IP>:3000` on the same Wi-Fi. Sign in with email and password there (Google sign-in needs a real domain). Installing it as an app needs a deployed HTTPS copy.

To deploy your own copy, follow [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md). It takes about 30 minutes and costs nothing.

## Roadmap

| Milestone | Status |
| --- | --- |
| 0. Foundation: auth, age gate, PWA, branding, CI | ✅ |
| 1. Leagues, invites, roles and the settings editor | ✅ |
| 2. NFL data layer (players, schedule, stats, projections) | ✅ |
| 3. Rosters, lineups, scoring, matchups, standings | ✅ |
| 4. Waivers, free agents, trades | ✅ |
| 5. Live draft room | ✅ |
| 6. Playoffs, season rollover, record book | ⏳ |
| 7. Chat, moderation, notifications | ⏳ |
| 8. Insights | ⏳ |
| 9. Fun modules: coin picks, challenges, AI recaps, awards | ⏳ |
| 10. Hardening and launch for the 2027 season | ⏳ |

## Tech

Next.js 16 · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth, Realtime, row-level security, pg_cron) · Vitest · PGlite. Every rule is enforced in the database or on the server, never only in the browser. Details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Data and terms

This repo contains no data from any stats provider. Each instance fetches data with its own access, following each provider's terms. See [docs/PROVIDERS.md](docs/PROVIDERS.md).

## License

[MIT](LICENSE)
