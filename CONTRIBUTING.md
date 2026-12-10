# Contributing

Thanks for helping! This is a fantasy football app that friend groups run for themselves. Many players are teenagers, so safety rules matter as much as features.

## Get set up

You need Node 22+ (24 recommended), pnpm, and Docker Desktop (for the local database).

```bash
pnpm install
pnpm db:start            # starts a local Supabase in Docker and prints its keys
cp .env.example .env.local   # paste the printed URL and keys
pnpm dev                 # http://localhost:3000
```

Full details are in [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md).

## Before you open a pull request

```bash
pnpm check   # lint + typecheck + all tests (no Docker needed for tests)
```

Database tests run against an in-process Postgres ([PGlite](https://pglite.dev)), so they work anywhere, including CI.

## Ground rules

1. **Rules are enforced on the server.** Never trust the browser to enforce a lineup lock, waiver rule, trade review, or coin limit. Put the rule in a Postgres function or server action, and test it.
2. **Every table has row-level security.** New tables go in a new migration file in `supabase/migrations/` that enables RLS, revokes default privileges, grants only what's needed, and comes with tests in `tests/db/`.
3. **Pure logic lives in `src/domain/`.** Scoring, waivers, schedules, tiebreakers and similar logic are plain TypeScript with no I/O, so they're easy to unit test. Add tests next to the code (`*.test.ts`).
4. **User-facing text lives in `src/copy/`.** Never use gambling words (bet, odds, parlay…) or show money symbols. A test enforces this. See [docs/SAFETY.md](docs/SAFETY.md).
5. **No secrets or real data in the repo.** Use environment variables (documented in `.env.example`). Seed data uses fake managers. Never commit data downloaded from stats providers.
6. **Keep fun features modular.** New fun features go in `src/features/<name>/` (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).

## Code style

- TypeScript strict mode, ESLint (`pnpm lint`).
- Small, readable functions. Comment the *why*, not the *what*.
- Mobile first: design for a phone, then check desktop.

## Commit messages

Short and descriptive, in the imperative: `Add waiver priority tiebreak`, not `fixed stuff`.
