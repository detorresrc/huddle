"use client";

import { useActionState } from "react";
import type { FormState } from "@/app/actions";

export function ActionForm({
  action,
  placeholder,
  label,
  privateToggle = false,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  placeholder: string;
  label: string;
  privateToggle?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-2">
      <div className="flex gap-2">
        <input name="name" required placeholder={placeholder} aria-label={placeholder} className="input flex-1" />
        <button disabled={pending} className="btn-primary">{pending ? "..." : label}</button>
      </div>
      {privateToggle && (
        <label className="flex items-center gap-2 text-xs opacity-80">
          <input type="checkbox" name="private" /> Private (invite only)
        </label>
      )}
      {state?.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}
