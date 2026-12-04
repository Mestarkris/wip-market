import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useQueryClient } from "@tanstack/react-query";
import { useBalances, useWallet } from "../lib/hooks";
import { FAUCET_URL, USDC_MINT } from "../lib/config";
import { usd } from "../lib/format";
import { SlipDrawer } from "./SlipDrawer";

const NAV = [["/", "Feed"], ["/portfolio", "Portfolio"], ["/sources", "Sources"], ["/admin", "Admin"]] as const;

function FaucetButton() {
  const wallet = useWallet();
  const balances = useBalances();
  const qc = useQueryClient();
  const [state, setState] = useState("");
  if (!wallet) return null;
  const bal = balances.data?.get(USDC_MINT) ?? 0;
  async function drip() {
    setState("…");
    try {
      const r = await fetch(FAUCET_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: wallet!.publicKey.toBase58() }) });
      setState(r.ok ? "+1,000" : r.status === 429 ? "try in 1h" : "faucet error");
      qc.invalidateQueries({ queryKey: ["balances"] });
    } catch { setState("faucet error"); }
  }
  return (
    <button onClick={drip} className="hidden rounded-lg border border-line px-3 py-2 text-sm text-muted hover:text-ink sm:block" title="Get 1,000 test USDC (devnet)">
      {usd(bal)} {state ? `· ${state}` : "· get test USDC"}
    </button>
  );
}

export function Layout() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
          <NavLink to="/" className="flex items-center gap-2 font-bold tracking-tight">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" /> <span className="font-display text-[17px]">WIP Market</span>
          </NavLink>
          <nav className="hidden gap-1 sm:flex">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `rounded-lg px-3 py-1.5 text-sm ${isActive ? "bg-panel-2 text-ink" : "text-muted hover:text-ink"}`}>{label}</NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2"><FaucetButton /><WalletMultiButton /></div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 sm:hidden">
          {NAV.map(([to, label]) => <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `rounded-lg px-3 py-1 text-sm ${isActive ? "bg-panel-2" : "text-muted"}`}>{label}</NavLink>)}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 pb-28"><Outlet /></main>
      <footer className="mx-auto max-w-5xl border-t border-line px-4 pt-4 pb-24 text-xs text-muted">Solana devnet · test USDC only · prices by pm-AMM · news from public RSS feeds</footer>
      <SlipDrawer />
    </div>
  );
}
