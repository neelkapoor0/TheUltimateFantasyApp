# Safety, privacy and fake coins

Many people who play in friend leagues are teenagers. This app is designed to be safe for players aged 13 and up, with no real money and nothing that works like gambling. This page explains the rules, how the code enforces them, and what you should know if you run your own copy.

*This is not legal advice. If you run a public or commercial instance, talk to a lawyer about the laws where you live.*

## Who can sign up: 13 and older

- Before an account is created, sign-up asks a neutral question: "When were you born?" (month and year). The year list starts at the current year so it doesn't hint at the cutoff.
- Anyone who **might** be under 13 is blocked. We only know month and year, so during someone's birth month we assume their birthday hasn't happened yet. The same rule is enforced in the database (`public.min_possible_age`, `public.complete_onboarding`), not just the form.
- A blocked answer sets a cookie that stops the form from being retried with a different year for a day.
- Google sign-ups answer the same question during onboarding. If the answer is under 13, the account and email are **deleted immediately**.
- Only birth month and year are stored, never a full birth date.

Why 13? In the US, COPPA requires verified parental consent before collecting personal information (such as an email address) from children under 13. Blocking under-13s avoids collecting that data at all.

## Teen protections (under 18)

People who might be under 18 automatically get:

- Push-notification quiet hours from 9 PM to 8 AM (they can change this).
- AI recaps and roasts capped at "Friendly" in any league that has a member under 18 (milestone 9).

## Fake coins, never money

The app has a fake currency (default name **Coins**, renameable by the instance admin).

- Coins can't be bought, sold, transferred between players, cashed out, or exchanged for anything. There is no payment code in this project.
- Waiver bidding uses a separate **waiver coins** budget, so coin-pick winnings can never buy players.
- **Coin picks** (milestone 9): players put fake coins on picks (matchup winners, over/under on our own projections, commissioner props). To keep it from becoming a "chasing losses" loop:
  - at most 20% of your balance on one pick, and at most 10 open picks per week
  - no multi-pick combos
  - a weekly top-up, plus a bailout back to 100 for anyone below that
  - balances never go negative and reset each season
  - payouts are fixed and come from our own projections, never from sportsbook data
- **Friendly challenges** award badges and bragging rights only. No coins change hands.
- Commissioners can turn coin picks off for their league; the instance admin can turn them off for everyone.

## No gambling vocabulary

The UI never says bet, wager, odds, sportsbook, parlay, gamble, jackpot or cash out, and never shows money amounts. We say "pick", "coins on the line", "underdog" and "playoff chances". `src/safety/safety.test.ts` scans every UI file and fails CI if a banned word appears. The list lives in `src/safety/vocabulary.ts`.

## Social safety

- **Private by design**: leagues are invite-only, there are no public profiles, no user search, and **no direct messages**. All chat happens in league channels that every member and the commissioner can see.
- **Minimal data**: a display name (we suggest a nickname), a built-in avatar, birth month and year, time zone. No real names, location, phone numbers, or contacts. Photo uploads are off by default.
- **Word filter**: chat, comments, league names, team names, display names and AI output go through a profanity filter (`src/safety/word-filter.ts`, built on [obscenity](https://github.com/jo3-l/obscenity)). Admins can add their own words.
- **Moderation** (milestone 7): a Report button on every message, commissioners can delete messages and mute members, and the instance admin gets a report queue.

## AI features (optional)

AI recaps and roasts only run if the instance has an Anthropic API key. The AI only **posts** (recaps, roasts, draft grades); it never has one-on-one conversations with players. Its instructions forbid comments about appearance, identity, family, school or anything personal, and forbid swearing. Its output goes through the word filter before posting, and commissioners can delete any AI post.

If you enable AI on an instance used by minors, read Anthropic's usage policies about products used by minors first.

## Your data

- Users can change their profile at any time, and (milestone 7) download their data or delete their account.
- No ads, analytics, or third-party trackers are included.
- Player headshots and NFL logos are fetched by the server (`/img/...`) and served from the app itself, so visitors' devices never contact Sleeper or ESPN.
- `/privacy` is a plain-language privacy page template. If you run an instance, read it and adjust it.

## If you run an instance

- You are responsible for your instance and its users. Keep it private to your friends.
- Keep the secret key secret. Never put it in a variable starting with `NEXT_PUBLIC_`.
- Turn on email confirmation and a real SMTP sender if people you don't know well will join.
- Review reports in the admin screen.
