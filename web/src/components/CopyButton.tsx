import { useState } from "react";
import { Check, Copy } from "lucide-react";

export default function CopyButton({
  text,
  label,
  successMessage,
}: {
  text: string;
  label: string;
  successMessage: string;
}) {
  const [state, setState] = useState<"idle" | "copying" | "copied" | "error">(
    "idle",
  );

  async function copy() {
    setState("copying");
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="copy-control">
      <button
        className="secondary-button"
        disabled={state === "copying"}
        onClick={copy}
      >
        {state === "copied" ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <Copy size={16} aria-hidden="true" />
        )}
        {state === "copying" ? "Copying…" : label}
      </button>
      <span className="copy-status" role="status" aria-live="polite">
        {state === "copied"
          ? successMessage
          : state === "error"
            ? "Copying was blocked. Select the displayed text and copy it manually."
            : ""}
      </span>
    </div>
  );
}
