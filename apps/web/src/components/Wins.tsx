import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Trophy, Volume2, VolumeX, X } from "lucide-react";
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

const CONFETTI = ["var(--color-accent)", "var(--color-yes)", "var(--color-ink)"];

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
    <div role="status" aria-live="polite" className="fixed inset-x-4 bottom-20 z-50 mx-auto max-w-sm sm:bottom-8">
      <Confetti />
      <div className="win-card relative rounded-2xl border border-line-strong bg-panel p-5 shadow-[0_16px_48px_rgba(0,0,0,0.5)]">
        <div className="flex items-center gap-2 text-sm text-ink-2">
          <Trophy size={16} strokeWidth={1.5} className="text-accent" aria-hidden />
          Bet #{win.id} won
          <button onClick={toggleSound} className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-panel-2 hover:text-ink" aria-label={sound ? "Mute win sound" : "Turn win sound on"}>
            {sound ? <Volume2 size={16} strokeWidth={1.5} /> : <VolumeX size={16} strokeWidth={1.5} />}
          </button>
          <button onClick={() => setWin(null)} className="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-panel-2 hover:text-ink" aria-label="Close">
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>
        <p className="tnum mt-2 font-mono text-4xl font-medium text-yes">+{usd(win.payout ?? 0)}</p>
        <p className="tnum mt-2 text-sm text-ink-2">{win.legs.length > 1 ? `${win.legs.length} picks` : "1 pick"} at {fmtX(win.odds)} on a {usd(win.stake)} stake. Already in your wallet</p>
        {win.payout_sig && (
          <a href={explorerTx(win.payout_sig)} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 text-sm text-ink-2 transition-colors duration-150 hover:text-ink">
            View the payout on Solana <ExternalLink size={14} strokeWidth={1.5} aria-hidden />
          </a>
        )}
      </div>
    </div>
  );
}

/** Everyone's recent combo wins, paid on-chain: a quiet strip above the news. */
export function WinsTicker() {
  const wins = useQuery({ queryKey: ["wins"], queryFn: api.combos.wins, refetchInterval: 20_000 });
  const list = wins.data ?? [];
  if (!list.length) return null;
  return (
    <div className="mb-6 flex items-center gap-4 overflow-hidden rounded-xl border border-line bg-panel px-4 py-2.5">
      <span className="flex shrink-0 items-center gap-2 text-sm text-ink-2"><Trophy size={16} strokeWidth={1.5} className="text-accent" aria-hidden />Recent wins</span>
      <ul className="flex min-w-0 gap-6 overflow-x-auto [scrollbar-width:none]">
        {list.slice(0, 10).map((w, i) => (
          <li key={w.id} className={`tnum shrink-0 font-mono text-xs text-muted ${i === 0 ? "rise" : ""}`}>
            <a href={explorerTx(w.payout_sig)} target="_blank" rel="noreferrer" className="transition-colors duration-150 hover:text-ink">
              {w.wallet} won <span className="text-yes">{usd(w.payout)}</span> · {w.legs > 1 ? `${w.legs} picks` : "1 pick"} at {fmtX(w.odds)} · {ago(w.paid_at)}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
