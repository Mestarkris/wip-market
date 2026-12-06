import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { Ticket } from "lucide-react";
import { useSlip } from "../lib/slip";
import { usd } from "../lib/format";
import { SlipBody } from "./SlipBody";

const sheet = { type: "spring", duration: 0.45, bounce: 0.12 } as const;

/**
 * The slip away from the wide feed. Phones open it from the bottom tab as a sheet you can flick down to close;
 * laptops get a floating bar that opens it as a panel. On the wide feed the slip is a permanent column instead.
 */
export function SlipDrawer() {
  const { legs, open, setOpen, mode, comboStake } = useSlip();
  const path = useLocation().pathname;
  // pages with the slip as a permanent column on wide screens
  const onFeed = path === "/" || path.startsWith("/q/");
  const stake = mode === "combo" || legs.some((l) => !l.marketPda) ? comboStake : legs.reduce((s, l) => s + (l.usdc || 0), 0);
  const hideWide = onFeed ? "xl:hidden" : "";
  const drag = useDragControls();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  return (
    <>
      <AnimatePresence>
        {legs.length > 0 && !open && (
          <motion.button key="bar" onClick={() => setOpen(true)} aria-expanded={open}
            initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16, transition: { duration: 0.15 } }} transition={sheet}
            className={`press fixed bottom-6 right-6 z-30 hidden h-12 items-center gap-3 rounded-xl bg-accent pl-4 pr-3 text-sm font-bold text-accent-ink shadow-[var(--shadow-float)] hover:bg-accent-hover lg:flex ${hideWide}`}>
            <Ticket size={18} strokeWidth={2} aria-hidden />
            Bet slip
            <span className="tnum rounded-md bg-accent-ink/15 px-2 py-1 text-xs">{legs.length} pick{legs.length === 1 ? "" : "s"} · {usd(stake)}</span>
          </motion.button>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {open && (
          <div key="sheet" className={hideWide}>
            <motion.div className="fixed inset-0 z-40 bg-[#050b10]/60" onClick={() => setOpen(false)} aria-hidden
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.2 } }} />
            <motion.aside aria-label="Bet slip" role="dialog" aria-modal="true"
              initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%", transition: { duration: 0.22, ease: [0.32, 0.72, 0, 1] } }} transition={sheet}
              drag="y" dragControls={drag} dragListener={false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.05, bottom: 0.6 }}
              onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 500) setOpen(false); }}
              className="fixed inset-x-0 bottom-0 z-50 max-h-[88vh] overflow-y-auto rounded-t-2xl bg-panel pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-float)] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[400px] sm:rounded-2xl">
              <div onPointerDown={(e) => drag.start(e)} className="flex h-5 cursor-grab touch-none items-end justify-center sm:hidden" aria-hidden><span className="h-1 w-10 rounded-full bg-panel-3" /></div>
              <SlipBody onClose={() => setOpen(false)} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
