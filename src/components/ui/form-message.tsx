import { cn } from "@/lib/cn";

export function FormMessage({ tone = "error", children }: { tone?: "error" | "success" | "info"; children?: string | null }) {
  if (!children) return null;
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-2xl border px-4 py-3 text-sm font-medium",
        tone === "error" && "border-danger/30 bg-danger/10 text-danger",
        tone === "success" && "border-success/30 bg-success/10 text-success",
        tone === "info" && "border-info/30 bg-info/10 text-info",
      )}
    >
      {children}
    </p>
  );
}
