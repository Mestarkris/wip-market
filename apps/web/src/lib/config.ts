export const ENGINE_URL = (import.meta.env.VITE_ENGINE_URL as string) || "http://127.0.0.1:8000";

/**
 * The engine runs behind a free Cloudflare quick tunnel whose address changes when it restarts. scripts/serve-public.sh
 * publishes the current address to engine-url.txt on the repo's `engine` branch, and the site reads it at startup, so neither
 * website needs a rebuild. The address baked in at build time is the fallback.
 */
const ENGINE_FILE = "https://raw.githubusercontent.com/Mestarkris/wip-market/engine/engine-url.txt";
/** A copy of the news, saved every 30 minutes by scripts/publish_snapshot.py. Shown while the engine cannot be reached. */
export const SAVED_NEWS = "https://raw.githubusercontent.com/Mestarkris/wip-market/snapshot/stories.json";
let engine: Promise<string> | null = null;

export function engineUrl(): Promise<string> {
  return (engine ??= (async () => {
    if (import.meta.env.DEV) return ENGINE_URL;
    try {
      const r = await fetch(`${ENGINE_FILE}?t=${Math.floor(Date.now() / 60_000)}`, { signal: AbortSignal.timeout(3000) });
      const url = (await r.text()).trim();
      if (r.ok && /^https:\/\/[\w.-]+$/.test(url)) return url;
    } catch { /* GitHub unreachable: use the built-in address */ }
    return ENGINE_URL;
  })());
}

/** After a network failure the tunnel may have moved: look the address up again on the next request. */
export const forgetEngineUrl = () => { engine = null; };
export const RPC_URL = (import.meta.env.VITE_SOLANA_RPC_URL as string) || "https://api.devnet.solana.com";
export const PROGRAM_ID = (import.meta.env.VITE_PM_AMM_PROGRAM_ID as string) || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const USDC_MINT = (import.meta.env.VITE_USDC_MINT as string) || "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;
