import { useLocation } from "react-router-dom";
import { Layers } from "lucide-react";
import { useSlip } from "../lib/slip";
import { usd } from "../lib/format";
import { SlipBody } from "./SlipBody";

/**
 * The slip away from the desktop feed: a bar that shows the picks and opens the slip as a sheet.
 * On the desktop feed the slip is a permanent column instead, so the bar hides there.
 */
export function SlipDrawer() {
  const { legs, open, setOpen, mode, comboStake } = useSlip();
  const onFeed = useLocation().pathname === "/";
  const stake = mode === "combo" && legs.length > 1 ? comboStake : legs.reduce((s, l) => s + (l.usdc || 0), 0);
  const hideOnDesktop = onFeed ? "lg:hidden" : "";

  return (
    <>
      {legs.length > 0 && !open && (
        <button onClick={() => setOpen(true)} aria-expanded={open}
          className={`fixed inset-x-4 bottom-4 z-30 flex h-12 items-center gap-3 rounded-xl bg-panel-2 px-4 text-sm ring-1 ring-line-strong shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-colors duration-150 hover:bg-[#2a2a2c] sm:inset-x-auto sm:right-6 sm:bottom-6 ${hideOnDesktop}`}>
          <Layers size={16} strokeWidth={1.5} aria-hidden />
          <span className="font-medium">{mode === "combo" && legs.length > 1 ? "Combo" : "Slip"}</span>
          <span className="tnum ml-auto font-mono text-ink-2">{legs.length} pick{legs.length === 1 ? "" : "s"} · {usd(stake)}</span>
        </button>
      )}
      {open && (
        <>
          <div className={`fixed inset-0 z-30 bg-black/50 ${hideOnDesktop}`} onClick={() => setOpen(false)} aria-hidden />
          <aside aria-label="Slip"
            className={`rise fixed inset-x-0 bottom-0 z-40 max-h-[85vh] overflow-y-auto rounded-t-2xl border border-line-strong bg-panel p-5 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[400px] sm:rounded-2xl ${hideOnDesktop}`}>
            <SlipBody onClose={() => setOpen(false)} />
          </aside>
        </>
      )}
    </>
  );
}
