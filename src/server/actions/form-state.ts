/** The shape every form action returns to useActionState. */
export interface FormState {
  status: "idle" | "error" | "success";
  message?: string;
  /** Field-specific errors, keyed by input name. */
  fieldErrors?: Record<string, string>;
  /** Echo of submitted values so the form can repopulate after an error. */
  values?: Record<string, string>;
}

export const idleState: FormState = { status: "idle" };

export function errorState(message: string, extra: Partial<FormState> = {}): FormState {
  return { status: "error", message, ...extra };
}
