"use client";

import { useState, useTransition } from "react";
import { insightsCopy } from "@/copy/insights";
import { optimalLineup } from "@/domain/lineup";
import type { RosterSlots } from "@/domain/settings/schema";
import { saveLineup } from "@/server/actions/season";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import type { EditorPlayer } from "./lineup-editor";

/**
 * The lineup checkup's one-tap fix: start the highest-projected players and
 * save, the same as "Best lineup" then "Save" in the editor. Locked players
 * stay where they are (the database refuses to move them anyway).
 */
export function BestLineupButton({ leagueId, teamId, week, slots, players }: { leagueId: string; teamId: string; week: number; slots: RosterSlots; players: EditorPlayer[] }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const c = insightsCopy.checkup;

  function fix() {
    const roster = players.map((p) => ({ ...p, points: p.projected }));
    const current = players.map((p) => ({ playerId: p.playerId, slot: p.slot }));
    const lineup = optimalLineup(roster, slots, current).map((a) => ({ player_id: a.playerId, slot: a.slot }));
    setError(null);
    startTransition(async () => {
      const result = await saveLineup({ leagueId, teamId, week, lineup });
      if (!result.ok) setError(result.message);
    });
  }

  return (
    <div className="space-y-2">
      <Button type="button" size="sm" onClick={fix} disabled={pending}>
        {pending ? c.fixing : c.fix}
      </Button>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
    </div>
  );
}
