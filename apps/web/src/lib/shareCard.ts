import type { ComboT } from "./api";
import { fmtX } from "./combo";
import { usd } from "./format";

const W = 1200, H = 630;
const C = { bg: "#0f1b25", panel: "#15242f", panel2: "#1e3140", ink: "#eef4f8", ink2: "#a6b9c7", muted: "#7f95a5", accent: "#2fe07a", gold: "#f5c451" };
const SITE = "mestarkris.github.io/wip-market";

function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}

/** A 1200x630 card for a won (or cashed-out) bet: the amount in gold, the picks, the odds. Drawn in the browser. */
export async function drawWinCard(c: ComboT): Promise<Blob> {
  await Promise.all([document.fonts.load("700 120px 'Barlow Condensed'"), document.fonts.load("600 28px Manrope"), document.fonts.load("700 28px Manrope")]).catch(() => {});
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

  // ticket panel with a perforated edge
  const x = 64, y = 64, w = W - 128, h = H - 128;
  ctx.fillStyle = C.panel;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 28); ctx.fill();
  ctx.fillStyle = C.bg;
  for (let i = y + 24; i < y + h - 12; i += 28) { ctx.beginPath(); ctx.arc(x + 720, i, 5, 0, Math.PI * 2); ctx.fill(); }

  // brand
  ctx.fillStyle = C.accent; ctx.beginPath(); ctx.roundRect(x + 48, y + 46, 14, 34, 4); ctx.fill();
  ctx.fillStyle = C.ink; ctx.font = "700 34px 'Barlow Condensed', sans-serif"; ctx.textBaseline = "middle";
  ctx.fillText("WIP MARKET", x + 76, y + 64);

  const cashed = c.result === "cashout";
  ctx.fillStyle = C.ink2; ctx.font = "600 26px Manrope, sans-serif";
  ctx.fillText(cashed ? `Cashed out bet #${c.id}` : `Bet #${c.id} won`, x + 48, y + 150);
  ctx.fillStyle = C.gold; ctx.font = "700 150px 'Barlow Condensed', sans-serif"; ctx.textBaseline = "alphabetic";
  ctx.fillText(`+${usd(c.payout ?? c.potential_payout)}`, x + 44, y + 320);
  ctx.fillStyle = C.ink2; ctx.font = "600 26px Manrope, sans-serif";
  ctx.fillText(`${usd(c.stake)} stake at ${fmtX(c.odds)}`, x + 48, y + 372);
  ctx.fillStyle = C.muted; ctx.font = "600 22px Manrope, sans-serif";
  ctx.fillText("Settled from public data. Test USDC on Solana devnet", x + 48, y + h - 52);

  // picks on the stub
  const sx = x + 760, sw = w - 760 - 40;
  ctx.fillStyle = C.ink2; ctx.font = "700 22px Manrope, sans-serif";
  ctx.fillText(c.legs.length > 1 ? `${c.legs.length} picks` : "The pick", sx, y + 78);
  c.legs.slice(0, 4).forEach((l, i) => {
    const ty = y + 104 + i * 92;
    ctx.fillStyle = C.panel2; ctx.beginPath(); ctx.roundRect(sx, ty, sw, 78, 14); ctx.fill();
    ctx.fillStyle = C.ink; ctx.font = "600 20px Manrope, sans-serif";
    const q = l.option_label ? `${l.group_title}` : l.question;
    ctx.fillText(fit(ctx, q, sw - 32), sx + 16, ty + 32);
    ctx.fillStyle = l.result === "won" ? C.accent : C.ink2; ctx.font = "700 20px Manrope, sans-serif";
    ctx.fillText(fit(ctx, l.option_label ?? (l.side === "yes" ? "Yes" : "No"), sw - 120), sx + 16, ty + 60);
    ctx.fillStyle = C.ink; ctx.textAlign = "right"; ctx.fillText(fmtX(l.odds), sx + sw - 16, ty + 60); ctx.textAlign = "left";
  });
  if (c.legs.length > 4) { ctx.fillStyle = C.muted; ctx.font = "600 20px Manrope, sans-serif"; ctx.fillText(`+${c.legs.length - 4} more`, sx, y + h - 52); }
  else { ctx.fillStyle = C.muted; ctx.font = "600 20px Manrope, sans-serif"; ctx.fillText(SITE, sx, y + h - 52); }

  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("Could not draw the card"))), "image/png"));
}

export function shareText(c: ComboT) {
  const amt = usd(c.payout ?? c.potential_payout);
  const what = c.legs.length > 1 ? `a ${c.legs.length}-pick bet on the news` : `a bet on "${c.legs[0]?.group_title ?? c.legs[0]?.question ?? "the news"}"`;
  return `${c.result === "cashout" ? "Cashed out" : "Won"} ${amt} at ${fmtX(c.odds)} on ${what}. Settled from public data on WIP MARKET`;
}

/** Share the card with the system sheet where files can be shared; otherwise download it and open a post on X. */
export async function shareWin(c: ComboT) {
  const blob = await drawWinCard(c);
  const file = new File([blob], `wip-market-bet-${c.id}.png`, { type: "image/png" });
  const text = shareText(c);
  const url = `https://${SITE}/`;
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text, url }); return "shared"; } catch (e) { if ((e as Error).name === "AbortError") return "cancelled"; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`, "_blank", "noopener");
  return "downloaded";
}
