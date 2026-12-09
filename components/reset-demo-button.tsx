"use client";

import { useActionState, type FormEvent } from "react";
import { resetDemoDataAction, type DemoResetState } from "../app/actions/demo";
import { SubmitButton } from "./submit-button";

const initialState: DemoResetState = { kind: "idle", message: "" };

// Also used by the guided demo's Reset demo control.
export const RESET_DEMO_CONFIRM_MESSAGE =
  "Reset all demo data to the sample starting state? This removes listings and claims created during this session.";

type ResetDemoButtonProps = {
  compact?: boolean;
};

export function ResetDemoButton({ compact = false }: ResetDemoButtonProps) {
  const [state, formAction] = useActionState(resetDemoDataAction, initialState);

  function confirmReset(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm(RESET_DEMO_CONFIRM_MESSAGE)) {
      event.preventDefault();
    }
  }

  return (
    <div className="grid justify-items-start gap-2">
      <form action={formAction} onSubmit={confirmReset}>
        <SubmitButton
          pendingText="Resetting…"
          className={compact
            ? "button-secondary min-h-0 px-3 py-2 text-sm"
            : "button-primary"}
        >
          Reset demo data
        </SubmitButton>
      </form>
      {state.message && (
        <p className={`max-w-md rounded-lg border px-3 py-2 text-sm ${state.kind === "success" ? "border-green-300 bg-app-accent-soft text-green-950" : state.kind === "cooldown" ? "border-amber-300 bg-app-warn-soft text-app-warn" : "border-red-300 bg-red-50 text-red-900"}`} role="status" aria-live="polite">
          {state.message}
        </p>
      )}
    </div>
  );
}
