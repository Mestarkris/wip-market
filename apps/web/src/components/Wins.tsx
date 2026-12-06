import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { ExternalLink, Share2, Trophy, Volume2, VolumeX, X } from "lucide-react";
import { shareWin } from "../lib/shareCard";
import { CoinsArt } from "./Art";
import { api, type ComboT } from "../lib/api";
import { useWallet } from "../lib/hooks";
import { explorerTx } from "../lib/config";
import { fmtX } from "../lib/combo";
import { ago, usd } from "../lib/format";

const SEEN_KEY = "wip-celebrated";
const SOUND_KEY = "wip-sound";
const DAY = 86_400_000;

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const seen = () => new Set<number>(JSON.parse(store.get(SEEN_KEY) ?? "[]"));
const markSeen = (id: number) => store.set(SEEN_KEY, JSON.stringify([...seen(), id].slice(-200)));
export const soundOn = () => store.get(SOUND_KEY) !== "off";

/** A short two-note chime, made in the browser so there is no audio file to load. */
export function chime() {
  if (!soundOn()) return;
  try {
    const ctx = new AudioContext();
    [[659.25, 0], [987.77, 0.12]].forEach(([f, t]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = f;
      const at = ctx.currentTime + t;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.09, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(at); o.stop(at + 0.55);
    });
    setTimeout(() => ctx.close(), 900);
  } catch { /* no audio available */ }
}

const CONFETTI = ["var(--color-gold)", "var(--color-accent)", "#ffe08a"];

function Confetti() {
  const pieces = useRef(Array.from({ length: 18 }, (_, i) => ({
    left: 8 + Math.random() * 84, delay: Math.random() * 0.25, dur: 0.9 + Math.random() * 0.6,
    rot: Math.random() * 360, drift: (Math.random() - 0.5) * 60, color: CONFETTI[i % 3],
  }))).current;
  return (
    <div className="confetti pointer-events-none absolute inset-x-0 -top-2 h-40 overflow-hidden" aria-hidden>
      {pieces.map((p, i) => (
        <span key={i} style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`,
          ["--rot" as string]: `${p.rot}deg`, ["--drift" as string]: `${p.drift}px` }} />
      ))}
    </div>
  );
}

/** Watches the connected wallet's combos and celebrates each new win once: card, a little confetti, a chime. */
export function WinWatcher() {
  const wallet = useWallet();
  const key = wallet?.publicKey.toBase58();
  const qc = useQueryClient();
  const combos = useQuery({ queryKey: ["combos", key], queryFn: () => api.combos.mine(key!), enabled: !!key, refetchInterval: 15_000 });
  const [win, setWin] = useState<ComboT | null>(null);
  const [sound, setSound] = useState(soundOn());

  useEffect(() => {
    if (win || !combos.data) return;
    const done = seen();
    const fresh = combos.data.find((c) => c.result === "won" && c.status === "paid" && !done.has(c.id)
      && Date.now() - +new Date(c.paid_at ?? c.created_at) < DAY);
    if (!fresh) return;
    markSeen(fresh.id);
    setWin(fresh);
    chime();
    qc.invalidateQueries({ queryKey: ["balances"] });
  }, [combos.data, win, qc]);

  useEffect(() => {
    if (!win) return;
    const t = setTimeout(() => setWin(null), 10_000);
    return () => clearTimeout(t);
  }, [win]);

  if (!win) return null;
  function toggleSound() { const next = !sound; store.set(SOUND_KEY, next ? "on" : "off"); setSound(next); }
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm lg:bottom-8">
      <Confetti />
      <motion.div initial={{ opacity: 0, y: 24, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", duration: 0.5, bounce: 0.3 }}
        className="relative overflow-hidden rounded-2xl bg-panel p-5 shadow-[var(--shadow-float)] ring-1 ring-gold/30">
        <div className="pointer-events-none absolute -right-10 -top-16 h-44 w-44 rounded-full bg-gold/10 blur-2xl" aria-hidden />
        <div className="relative flex items-center gap-2 text-sm font-semibold text-ink-2">
          <Trophy size={16} strokeWidth={2} className="text-gold" aria-hidden />
          Bet #{win.id} won
          <button onClick={toggleSound} className="press ml-auto grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-ink" aria-label={sound ? "Mute win sound" : "Turn win sound on"}>
            {sound ? <Volume2 size={16} strokeWidth={1.75} /> : <VolumeX size={16} strokeWidth={1.75} />}
          </button>
          <button onClick={() => setWin(null)} className="press grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-ink" aria-label="Close">
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
        <div className="relative mt-3 flex items-end gap-4">
          <p className="tnum font-display text-5xl font-bold leading-none text-gold">+{usd(win.payout ?? 0)}</p>
          <CoinsArt className="coins ml-auto h-14 w-20 shrink-0" />
        </div>
        <p className="tnum relative mt-3 text-sm text-ink-2">{win.legs.length > 1 ? `${win.legs.length} picks` : "1 pick"} at {fmtX(win.odds)} on a {usd(win.stake)} stake. Already in your wallet</p>
        <div className="relative mt-4 flex items-center gap-4">
          <button onClick={() => shareWin(win)} className="press inline-flex h-10 items-center gap-2 rounded-lg bg-gold px-4 text-sm font-bold text-[#2a1f00] hover:brightness-110">
            <Share2 size={16} strokeWidth={2} aria-hidden />Share the win
          </button>
          {win.payout_sig && (
            <a href={explorerTx(win.payout_sig)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold text-ink-2 transition-colors duration-150 hover:text-ink">
              Payout on Solana <ExternalLink size={14} strokeWidth={1.75} aria-hidden />
            </a>
          )}
        </div>
      </motion.div>
    </div>
  );
}

/** Everyone's recent combo wins, paid on-chain: a quiet strip above the news. */
export function WinsTicker() {
  const wins = useQuery({ queryKey: ["wins"], queryFn: api.combos.wins, refetchInterval: 20_000 });
  const list = wins.data ?? [];
  if (!list.length) return null;
  return (
    <div className="flex items-center gap-4 overflow-hidden rounded-xl bg-panel px-4 py-3">
      <span className="flex shrink-0 items-center gap-2 text-sm font-bold"><Trophy size={16} strokeWidth={2} className="text-gold" aria-hidden />Recent wins</span>
      <ul className="no-scrollbar flex min-w-0 gap-6 overflow-x-auto">
        {list.slice(0, 10).map((w, i) => (
          <li key={w.id} className={`tnum shrink-0 text-xs font-semibold text-muted ${i === 0 ? "rise" : ""}`}>
            <a href={explorerTx(w.payout_sig)} target="_blank" rel="noreferrer" className="transition-colors duration-150 hover:text-ink">
              <span className="text-ink-2">{w.wallet}</span> won <span className="font-bold text-gold">{usd(w.payout)}</span> at {fmtX(w.odds)}, {ago(w.paid_at)}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
