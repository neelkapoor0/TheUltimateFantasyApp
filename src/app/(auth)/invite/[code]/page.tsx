import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { leagueCopy } from "@/copy/leagues";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/server/auth";
import { INVITE_CODE } from "@/server/pending-invite";
import { JoinForm } from "@/components/leagues/join-form";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormMessage } from "@/components/ui/form-message";

export const metadata: Metadata = { title: "League invite", robots: { index: false } };

export default function InvitePage({ params }: PageProps<"/invite/[code]">) {
  return (
    <div className="space-y-6">
      <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{leagueCopy.invite.title}</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
        <Invite params={params} />
      </Suspense>
    </div>
  );
}

interface Preview {
  league_name: string;
  season: number;
  team_count: number;
  open_teams: number;
  valid: boolean;
}

async function Invite({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = raw.toUpperCase();
  if (!INVITE_CODE.test(code) || !isSupabaseConfigured()) return <FormMessage>{leagueCopy.invite.notFound}</FormMessage>;

  const supabase = await createClient();
  const [{ data }, user] = await Promise.all([
    supabase.rpc("invite_preview", { p_code: code }).maybeSingle<Preview>(),
    getCurrentUser(),
  ]);
  if (!data) return <FormMessage>{leagueCopy.invite.notFound}</FormMessage>;

  return (
    <Card className="space-y-5 text-center">
      <p className="text-5xl" aria-hidden>
        🏈
      </p>
      <div className="space-y-1">
        <h2 className="font-display text-2xl font-bold">{fill(leagueCopy.invite.joinTitle, { league: data.league_name })}</h2>
        <p className="text-muted">
          {fill(leagueCopy.invite.details, { season: String(data.season), open: String(data.open_teams), total: String(data.team_count) })}
        </p>
      </div>
      {!data.valid ? (
        <FormMessage>{leagueCopy.invite.invalid}</FormMessage>
      ) : data.open_teams === 0 ? (
        <FormMessage tone="info">{leagueCopy.invite.full}</FormMessage>
      ) : user?.profile.onboarded_at ? (
        <JoinForm code={code} />
      ) : user ? (
        <ButtonLink href={`/invite/${code}/start?to=onboarding`} size="lg" prefetch={false}>
          {leagueCopy.invite.join}
        </ButtonLink>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">{leagueCopy.invite.signInFirst}</p>
          <ButtonLink href={`/invite/${code}/start?to=signup`} size="lg" prefetch={false}>
            {leagueCopy.invite.signUp}
          </ButtonLink>
          <ButtonLink href={`/invite/${code}/start?to=login`} variant="secondary" size="lg" prefetch={false}>
            {leagueCopy.invite.signIn}
          </ButtonLink>
        </div>
      )}
    </Card>
  );
}
