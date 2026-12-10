import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-5 text-center">
      <p className="font-display text-7xl font-bold text-accent">404</p>
      <h1 className="font-display text-2xl font-bold">Fumbled. This page doesn&apos;t exist.</h1>
      <ButtonLink href="/" variant="secondary">
        Back to start
      </ButtonLink>
    </main>
  );
}
