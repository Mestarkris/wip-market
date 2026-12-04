export const ENGINE_URL = (import.meta.env.VITE_ENGINE_URL as string) || "http://127.0.0.1:8000";
export const RPC_URL = (import.meta.env.VITE_SOLANA_RPC_URL as string) || "https://api.devnet.solana.com";
export const PROGRAM_ID = (import.meta.env.VITE_PM_AMM_PROGRAM_ID as string) || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const USDC_MINT = (import.meta.env.VITE_USDC_MINT as string) || "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;
