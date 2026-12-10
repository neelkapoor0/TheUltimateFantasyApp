"use client";

import { useActionState, type ReactNode } from "react";
import { idleState, type FormState } from "@/server/actions/form-state";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

/**
 * A one-button form for quick actions (remove, revoke, archive…). Hidden
 * fields carry ids; an optional confirm() guards destructive actions.
 */
export function ActionButton({
  action,
  fields,
  label,
  pendingLabel,
  confirmText,
  variant = "secondary",
  size = "sm",
  className,
  showSuccess = false,
}: {
  action: Action;
  fields: Record<string, string>;
  label: ReactNode;
  pendingLabel?: ReactNode;
  confirmText?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  className?: string;
  showSuccess?: boolean;
}) {
  const [state, formAction] = useActionState(action, idleState);
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (confirmText && !window.confirm(confirmText)) event.preventDefault();
      }}
      className="space-y-2"
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SubmitButton variant={variant} size={size} className={className} pendingLabel={pendingLabel}>
        {label}
      </SubmitButton>
      {state.status === "error" || (showSuccess && state.message) ? (
        <FormMessage tone={state.status === "success" ? "success" : "error"}>{state.message || null}</FormMessage>
      ) : null}
    </form>
  );
}
