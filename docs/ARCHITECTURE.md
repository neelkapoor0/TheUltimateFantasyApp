# Architecture

A short tour for contributors. The goal: a phone-first fantasy football app that anyone can self-host for free, where **league rules are data, not code**, and **every rule is enforced on the server**.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Web app | Next.js 16 (App Router, Cache Components) + TypeScript + Tailwind 4 | Server Components keep data access on the server; installable PWA |
| Database, auth, realtime | Supabase (Postgres, Auth, Realtime, RLS) | Free tier fits friend leagues; row-level security enforces access in the database itself |
| Scheduling | Supabase `pg_cron` + `pg_net` calling `/api/jobs/*` | Vercel's free cron runs at most once a day; pg_cron can run every minute |
| Hosting | Vercel (free) | Zero-config Next.js hosting |
| Tests | Vitest + PGlite | Unit tests for pure logic; real Postgres (in-process) for migrations and RLS, so no Docker is needed in CI |

## Folder map

```
src/
  app/          Routes. (auth) = sign-in pages, (app) = signed-in pages with the tab bar
  components/   UI: ui/ (design system), shell/, auth/, profile/, pwa/
  domain/       PURE TypeScript rules (no I/O): age, scoring, waivers, schedule, draft…
  safety/       Word filter and the banned-vocabulary list
  server/       Server-only code: auth helpers (the data access layer), actions, jobs
  lib/          Small shared helpers: env, Supabase clients, routes, branding
  copy/         Every user-facing string (scanned by the safety tests)
  features/     Pluggable fun modules (arrive in milestone 9)
  providers/    NFL data provider adapters (arrive in milestone 2)
supabase/
  migrations/   Versioned SQL: tables, RLS policies, functions, cron jobs
tests/db/       Database tests (PGlite harness that imitates Supabase)
docs/           This file, self-hosting, providers, safety
```

## How a request is secured

1. **Proxy** (`src/proxy.ts`) refreshes the Supabase session cookie and sends signed-out visitors to `/login`. It's an optimistic check only.
2. **Server Components and Server Actions** get the user from `getCurrentUser()` in `src/server/auth.ts` (the data access layer), never from the browser.
3. **The database decides.** Every table has row-level security. Tables start with all privileges revoked, then grant only specific columns. Writes that carry rules (lineups, waivers, trades, picks, onboarding) go through `SECURITY DEFINER` Postgres functions that check `auth.uid()`, roles and timing inside one transaction, using the database clock.
4. **Scheduled jobs** use the service role (secret key) from server code only.

## Cache Components in practice

Cache Components is on (`next.config.ts`). Two rules follow from it:

- Anything that reads cookies (the session) must sit inside `<Suspense>`. Signed-in pages use `<Suspense><Authed>{(user) => …}</Authed></Suspense>`.
- Don't read the clock (`new Date()`) while prerendering. UI that needs the year uses `getCurrentYear()` (cached daily). Rule enforcement always uses the database clock.

Instance branding is cached with `'use cache'` and refreshed with `updateTag()` when the admin saves.

## League settings as data

Every league's rules (scoring, roster slots, waivers, trades, playoffs, draft, fun toggles) live in one JSON document validated by a versioned Zod schema (milestone 1). Nothing about leagues is hard-coded.

## Testing

- `src/**/*.test.ts`: pure logic (age rules, branding, safety filter…).
- `tests/db/*.test.ts`: migrations and RLS. `createTestDb()` boots PGlite, loads `tests/db/supabase-stub.sql` (roles, `auth.uid()`, Supabase's permissive default grants), then applies every migration. Helpers run queries as a user (`asUser`), signed out (`asAnon`), or as the service role (`asService`).
