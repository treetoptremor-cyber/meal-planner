"use client";

import { useState, useSyncExternalStore } from "react";
import { buttonClass, ConfirmButton, Notice, Sheet } from "@/components/ui";
import { useServerState } from "@/components/useServerState";

const nothing = () => () => {};
const useOrigin = () => useSyncExternalStore(nothing, () => window.location.origin, () => "");
const useCanShare = () => useSyncExternalStore(nothing, () => typeof navigator.share === "function", () => false);

/** Opens the shopping list to anyone with a link, no account needed, and closes it again. */
export function ShareList() {
  const share = useServerState<{ token: string | null } | null>(null, "/api/share");
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<"copied" | "failed" | null>(null);
  const origin = useOrigin();
  const canShare = useCanShare();
  const token = share.value?.token ?? null;
  const url = token ? `${origin}/list/${token}` : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("copied");
    } catch {
      // Older browsers, or a page served without https: copied by hand from the box.
      setCopied("failed");
    }
  };
  const send = async () => {
    try {
      await navigator.share({ title: "Shopping List", url });
    } catch {
      // Closed without sending.
    }
  };

  return (
    <>
      <button type="button" className="link" disabled={!share.ready} onClick={() => setOpen(true)}>
        {token ? "Shared by link" : "Share list"}
      </button>
      <Sheet open={open} onClose={() => { setOpen(false); setCopied(null); }} kicker="Shopping List" title="Share this list" focusKey={token ?? ""}>
        <div className="flex flex-col gap-3">
          <p>Anyone with the link can see this list and tick things off, without signing in. What they tick goes into your pantry, just as when you do.</p>
          {share.failure && <Notice tone="bad">{share.failure.message}</Notice>}
          {token ? (
            <>
              <label className="field-label">
                Link
                <input
                  readOnly
                  className="input"
                  value={url}
                  onFocus={(event) => event.target.select()}
                />
              </label>
              {copied === "copied" && <Notice tone="good" role="status">Copied.</Notice>}
              {copied === "failed" && <Notice tone="bad">Couldn&apos;t copy it for you. Copy the link from the box.</Notice>}
              <div className="tools">
                {canShare && (
                  <button type="button" className={buttonClass.primary} onClick={() => void send()}>
                    Send link
                  </button>
                )}
                <button type="button" className={canShare ? "link" : buttonClass.primary} onClick={() => void copy()}>
                  Copy link
                </button>
              </div>
              <ConfirmButton
                label="Stop sharing"
                confirm="Tap again to stop the link working"
                onConfirm={() => {
                  setCopied(null);
                  void share.send("DELETE", "/api/share");
                }}
              />
            </>
          ) : (
            <button type="button" className={`${buttonClass.primary} self-start`} disabled={share.disabled} onClick={() => void share.send("POST", "/api/share", undefined, "Making a link…")}>
              Make a link
            </button>
          )}
        </div>
      </Sheet>
    </>
  );
}
