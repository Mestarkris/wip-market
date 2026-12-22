import { useState } from "react";
import { Link, NavLink, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { BaseWalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { LayoutGrid, Newspaper, Plus, Radio, Receipt, Shield, Ticket, Trophy, type LucideIcon } from "lucide-react";
import { CATEGORIES } from "../lib/categories";
import { api, newsRefresh, useSavedNews } from "../lib/api";
import { useBalances, useWallet } from "../lib/hooks";
import { FAUCET_URL, USDC_MINT } from "../lib/config";
import { usd } from "../lib/format";
import { useSlip } from "../lib/slip";
import { isOpen } from "./MarketCard";
import { SlipDrawer } from "./SlipDrawer";
import { WinWatcher } from "./Wins";

const WALLET_LABELS = {
  "change-wallet": "Change wallet", connecting: "Connecting", "copy-address": "Copy address", copied: "Copied",
  disconnect: "Disconnect", "has-wallet": "Connect", "no-wallet": "Connect wallet",
};


/** Open questions per category, from the same stories query the feed uses. */
function useOpenCounts() {
  const stories = useQuery({ queryKey: ["stories"], queryFn: () => api.stories(), refetchInterval: newsRefresh });
  const counts = new Map<string, number>();
  let total = 0;
  for (const s of stories.data ?? []) {
    const n = s.markets.filter(isOpen).length;
    counts.set(s.category, (counts.get(s.category) ?? 0) + n);
    total += n;
  }
  return { counts, total };
}

/** Shown while the page runs on the saved copy of the news. It leaves by itself once the engine answers again. */
function SavedNewsNote() {
  const at = useSavedNews((s) => s.at);
  if (!at) return null;
  const when = new Date(at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <p role="status" className="mb-6 rounded-xl bg-panel px-4 py-3 text-sm text-ink-2">
      <span className="font-semibold text-ink">Showing the news as of {when}.</span> Live prices and betting are reconnecting, and this page updates by itself
    </p>
  );
}

function Faucet({ compact }: { compact?: boolean }) {
  const wallet = useWallet();
  const qc = useQueryClient();
  const [state, setState] = useState("");
  if (!wallet) return null;
  async function drip() {
    setState("Requesting");
    try {
      const r = await fetch(FAUCET_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: wallet!.publicKey.toBase58() }) });
      setState(r.ok ? "+$1,000.00" : r.status === 429 ? "Try again in an hour" : "Faucet unavailable");
      qc.invalidateQueries({ queryKey: ["balances"] });
    } catch { setState("Faucet unavailable"); }
    setTimeout(() => setState(""), 4000);
  }
  return (
    <button onClick={drip} title="Get 1,000 test USDC (devnet, once an hour)" aria-label="Get test USDC"
      className={`press flex h-10 items-center gap-2 rounded-r-[10px] bg-accent px-3 text-sm font-bold text-accent-ink hover:bg-accent-hover`}>
      <Plus size={16} strokeWidth={2.5} aria-hidden />
      {!compact && <span>{state || "Get test USDC"}</span>}
    </button>
  );
}

/** The wallet balance sits in the middle of the top bar, like a sportsbook's cash pill. */
function Balance({ compact }: { compact?: boolean }) {
  const wallet = useWallet();
  const balances = useBalances();
  if (!wallet) return null;
  const bal = balances.data?.get(USDC_MINT) ?? 0;
  return (
    <div className="flex items-stretch">
      <div className="flex h-10 items-center gap-2 rounded-l-[10px] bg-sunk px-3 ring-1 ring-inset ring-line">
        <span className="tnum text-sm font-bold">{usd(bal)}</span>
        {!compact && <span className="text-xs font-semibold text-muted">test USDC</span>}
      </div>
      <Faucet compact={compact} />
    </div>
  );
}

function RailLink({ to, icon: Icon, label, count, active }: { to: string; icon: LucideIcon; label: string; count?: number; active: boolean }) {
  return (
    <Link to={to} aria-current={active ? "page" : undefined}
      className={`press flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-semibold ${active ? "bg-panel-2 text-ink" : "text-ink-2 hover:bg-panel-2/60 hover:text-ink"}`}>
      <Icon size={18} strokeWidth={1.75} className={active ? "text-accent" : "text-muted"} aria-hidden />
      {label}
      {count ? <span className="tnum ml-auto text-xs font-semibold text-muted">{count}</span> : null}
    </Link>
  );
}

function Rail() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const cat = pathname === "/" ? params.get("c") ?? "all" : "";
  const { counts, total } = useOpenCounts();
  return (
    <aside className="sticky top-0 hidden h-screen flex-col border-r border-line bg-panel lg:flex" aria-label="Sections">
      <Link to="/" className="flex h-16 shrink-0 items-center gap-2 px-6">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" />
        <span className="font-display text-[22px] font-bold uppercase leading-none tracking-[0.02em]">WIP Market</span>
      </Link>
      <nav className="no-scrollbar flex-1 overflow-y-auto px-3 pb-6">
        <ul className="space-y-1">
          <li><RailLink to="/" icon={LayoutGrid} label="All stories" count={total} active={cat === "all"} /></li>
        </ul>
        <p className="mb-2 mt-6 px-3 text-xs font-semibold text-muted">Categories</p>
        <ul className="space-y-1">
          {CATEGORIES.map(([c, label, icon]) => (
            <li key={c}><RailLink to={`/?c=${c}`} icon={icon} label={label} count={counts.get(c)} active={cat === c} /></li>
          ))}
        </ul>
        <p className="mb-2 mt-6 px-3 text-xs font-semibold text-muted">Your account</p>
        <ul className="space-y-1">
          <li><RailLink to="/portfolio" icon={Receipt} label="My bets" active={pathname === "/portfolio"} /></li>
          <li><RailLink to="/leaders" icon={Trophy} label="Leaderboard" active={pathname === "/leaders"} /></li>
          <li><RailLink to="/sources" icon={Newspaper} label="Sources" active={pathname === "/sources"} /></li>
          <li><RailLink to="/admin" icon={Shield} label="Admin" active={pathname === "/admin"} /></li>
        </ul>
        {/* inside the scroll area, so on short screens it never sits on top of the last links */}
        <div className="mt-6 rounded-xl bg-panel p-4">
          <p className="flex items-center gap-2 text-xs font-semibold text-ink"><Radio size={14} strokeWidth={2} className="text-accent" aria-hidden />Solana devnet</p>
          <p className="mt-1 text-xs text-muted">Test USDC only. Winners are paid by the house wallet automatically</p>
        </div>
      </nav>
    </aside>
  );
}

/** Phone navigation: five thumbs-reach tabs, the slip in the middle. */
function BottomNav() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const { legs, setOpen } = useSlip();
  const cat = pathname === "/" ? params.get("c") ?? "all" : "";
  const item = (active: boolean) => `press flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${active ? "text-ink" : "text-muted"}`;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex h-16 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="Main">
      <Link to="/" className={item(cat === "all")}><LayoutGrid size={20} strokeWidth={1.75} aria-hidden />Stories</Link>
      <Link to="/?c=sports" className={item(cat === "sports")}><Trophy size={20} strokeWidth={1.75} aria-hidden />Sports</Link>
      <button onClick={() => setOpen(true)} className={item(false)} aria-label={`Bet slip, ${legs.length} picks`}>
        <span className="relative">
          <Ticket size={20} strokeWidth={1.75} className={legs.length ? "text-accent" : ""} aria-hidden />
          {legs.length > 0 && <span className="tnum absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-ink">{legs.length}</span>}
        </span>
        <span className={legs.length ? "text-ink" : ""}>Slip</span>
      </button>
      <Link to="/portfolio" className={item(pathname === "/portfolio")}><Receipt size={20} strokeWidth={1.75} aria-hidden />My bets</Link>
      <Link to="/sources" className={item(pathname === "/sources")}><Newspaper size={20} strokeWidth={1.75} aria-hidden />Sources</Link>
    </nav>
  );
}

export function Layout() {
  const wallet = useWallet();
  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
        <Rail />
        <div className="flex min-h-screen min-w-0 flex-col">
          <header className="sticky top-0 z-20 border-b border-line bg-panel/90 backdrop-blur">
            <div className="mx-auto flex h-16 max-w-[1480px] items-center gap-3 px-4 sm:px-6">
              <NavLink to="/" className="flex items-center gap-2 lg:hidden">
                <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" />
                <span className="hidden font-display text-xl font-bold uppercase leading-none sm:inline">WIP Market</span>
              </NavLink>
              <div className="flex flex-1 justify-end lg:justify-center">
                <span className="hidden sm:block"><Balance /></span>
                <span className="sm:hidden"><Balance compact /></span>
              </div>
              <div className={`flex items-center ${wallet ? "wallet-connected" : ""}`}>
                <BaseWalletMultiButton labels={WALLET_LABELS} />
              </div>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 pb-28 sm:px-6 lg:pb-12"><SavedNewsNote /><Outlet /></main>
          <footer className="border-t border-line pb-16 lg:pb-0">
            <p className="mx-auto max-w-[1480px] px-4 py-6 text-xs text-muted sm:px-6">
              Solana devnet, test USDC only. Bets are paid automatically by the house wallet. News from public RSS feeds; results from ESPN, Yahoo Finance, CoinGecko and Wikipedia
            </p>
          </footer>
        </div>
        <BottomNav />
        <SlipDrawer />
        <WinWatcher />
      </div>
    </MotionConfig>
  );
}
