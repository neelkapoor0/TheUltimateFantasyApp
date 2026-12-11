import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { copy } from "@/copy/en";
import { signOut } from "@/server/actions/auth";
import { Authed } from "@/components/shell/authed";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ProfileForm } from "@/components/profile/profile-form";
import { ThemeSwitch } from "@/components/profile/theme-switch";
import { Card } from "@/components/ui/card";
import { Button, buttonClasses } from "@/components/ui/button";

export const metadata: Metadata = { title: "Profile" };

const TIME_ZONES = Intl.supportedValuesOf("timeZone");

export default function ProfilePage() {
  return (
    <div className="space-y-6">
      <h1 className="headline text-4xl">{copy.profile.title}</h1>
      <Suspense fallback={<PageSkeleton />}>
        <Authed>
          {(user) => (
            <div className="space-y-6">
              <Card>
                <ProfileForm
                  timeZones={TIME_ZONES.includes(user.profile.time_zone) ? TIME_ZONES : [user.profile.time_zone, ...TIME_ZONES]}
                  initial={{
                    displayName: user.profile.display_name ?? "",
                    avatarEmoji: user.profile.avatar_emoji,
                    avatarColor: user.profile.avatar_color,
                    quietStart: user.profile.quiet_hours_start,
                    quietEnd: user.profile.quiet_hours_end,
                    timeZone: user.profile.time_zone,
                    isTeen: user.isTeen,
                  }}
                />
              </Card>
              <Card>
                <ThemeSwitch />
              </Card>
              {user.isAdmin ? (
                <Link href="/admin" className={buttonClasses("secondary", "lg")}>
                  {copy.admin.title}
                </Link>
              ) : null}
              <form action={signOut}>
                <Button type="submit" variant="ghost" size="lg">
                  {copy.common.signOut}
                </Button>
              </form>
            </div>
          )}
        </Authed>
      </Suspense>
    </div>
  );
}
