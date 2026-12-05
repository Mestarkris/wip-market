import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { BaseWalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useQueryClient } from "@tanstack/react-query";
import { Droplet } from "lucide-react";
import { useBalances, useWallet } from "../lib/hooks";
import { FAUCET_URL, USDC_MINT } from "../lib/config";
import { usd } from "../lib/format";
import { SlipDrawer } from "./SlipDrawer";
import { WinWatcher } from "./Wins";

const NAV = [["/", "News"], ["/portfolio", "Dashboard"], ["/sources", "Sources"], ["/admin", "Admin"]] as const;
const WALLET_LABELS = {
  "change-wallet": "Change wallet", connecting: "Connecting", "copy-address": "Copy address", copied: "Copied",
  disconnect: "Disconnect", "has-wallet": "Connect", "no-wallet": "Connect wallet",
};

function FaucetButton() {
  const wallet = useWallet();
  const balances = useBalances();
  const qc = useQueryClient();
  const [state, setState] = useState("");
  if (!wallet) return null;
  const bal = balances.data?.get(USDC_MINT) ?? 0;
  async function drip() {
    setState("Requesting");
    try {
      const r = await fetch(FAUCET_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: wallet!.publicKey.toBase58() }) });
      setState(r.ok ? "+$1,000.00" : r.status === 429 ? "Try again in an hour" : "Faucet unavailable");
      qc.invalidateQueries({ queryKey: ["balances"] });
    } catch { setState("Faucet unavailable"); }
  }
  return (
    <button onClick={drip} title="Get 1,000 test USDC (devnet, once an hour)"
      className="hidden h-9 items-center gap-2 rounded-lg px-3 text-sm text-ink-2 ring-1 ring-line transition-colors duration-150 hover:bg-panel-2 hover:text-ink sm:flex">
      <Droplet size={16} strokeWidth={1.5} aria-hidden />
      <span className="tnum font-mono text-[13px] text-ink">{usd(bal)}</span>
      <span>{state || "Get test USDC"}</span>
    </button>
  );
}

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex h-8 items-center rounded-lg px-3 text-sm transition-colors duration-150 ${isActive ? "bg-panel-2 text-ink" : "text-ink-2 hover:text-ink"}`;

export function Layout() {
  const wallet = useWallet();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1360px] items-center gap-6 px-4 sm:px-6">
          <NavLink to="/" className="flex items-center gap-2">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-6 w-6" />
            <span className="text-[17px] font-semibold tracking-[-0.01em]">WIP Market</span>
          </NavLink>
          <nav className="hidden items-center gap-1 sm:flex" aria-label="Main">
            {NAV.map(([to, label]) => <NavLink key={to} to={to} end={to === "/"} className={navClass}>{label}</NavLink>)}
          </nav>
          <div className={`ml-auto flex items-center gap-2 ${wallet ? "wallet-connected" : ""}`}>
            <FaucetButton />
            <BaseWalletMultiButton labels={WALLET_LABELS} />
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 sm:hidden" aria-label="Main">
          {NAV.map(([to, label]) => <NavLink key={to} to={to} end={to === "/"} className={navClass}>{label}</NavLink>)}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-8 pb-32 sm:px-6"><Outlet /></main>
      <footer className="border-t border-line">
        <p className="mx-auto max-w-[1360px] px-4 py-6 font-mono text-xs text-muted sm:px-6">
          Solana devnet · test USDC only · singles on pm-AMM, combos paid by the house wallet · news from public RSS feeds
        </p>
      </footer>
      <SlipDrawer />
      <WinWatcher />
    </div>
  );
}
