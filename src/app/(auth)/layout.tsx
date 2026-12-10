import { copy } from "@/copy/en";
import { isSupabaseConfigured } from "@/lib/env";
import { BrandMark } from "@/components/brand-mark";
import { FormMessage } from "@/components/ui/form-message";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-10 pt-[max(2rem,env(safe-area-inset-top))]">
      <div className="mb-10">
        <BrandMark />
      </div>
      {isSupabaseConfigured() ? null : (
        <div className="mb-6">
          <FormMessage tone="info">{copy.setup.body}</FormMessage>
        </div>
      )}
      <div className="flex-1">{children}</div>
    </main>
  );
}
