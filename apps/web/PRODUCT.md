# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
People who follow the news on their phone or laptop, often in the evening or while a game is on, and want to back a call on how a story ends. Most arrive with a Solana wallet (Phantom, Solflare, Backpack) and no test USDC yet. Hackathon judges are a second audience: they need to see a real bet placed and paid within a couple of minutes.

## Product Purpose
WIP MARKET turns every news story into something you can bet on. It reads public RSS feeds, groups articles into stories, and opens questions built from each story's own people, teams, companies and coins. Bets are paid in test USDC on Solana devnet. Success is a visitor going from headline to placed bet in under a minute, and a winner seeing the payout land in their wallet without claiming.

## Positioning
Other prediction markets list a few hundred questions a person chose and settle them by vote. WIP MARKET opens questions on every story automatically, and each one names the public data that settles it when it opens: ESPN final score, Yahoo daily close, CoinGecko price, or Wikipedia pageviews. Nobody votes; if the data cannot decide, the bet is voided and the stake returned.

## Operating Context
- News feed, story page, question page, bet slip, dashboard of the wallet's bets, sources leaderboard, admin.
- Single picks and multi-story combos share one slip. House odds are fixed at placement and move with the money for the next bettor.
- Questions on the pm-AMM program can also be traded non-custodially.
- Test USDC comes from a public faucet, 1,000 per hour.

## Capabilities and Constraints
- Solana devnet and test USDC only. No real money, ever, in this build.
- Everything runs on free services: GitHub Pages for the web, a Cloudflare tunnel for the engine, free public data APIs.
- Max payout per bet $250; one pick per story in a combo; minimum odds 1.10x.
- Some stories have nothing public data can settle; they stay news only.

## Brand Commitments
- Name: WIP MARKET (logo: favicon.svg mark).
- Voice: plain, specific, no hype, no exclamation marks. Numbers are exact.
- Visual direction pinned by the owner (5 Dec 2026): "Night casino, green odds", a sportsbook layout in the spirit of Stake: left category rail, odds buttons, bet slip on the right. Our own brand, never Stake's logo, name or exact palette.

## Evidence on Hand
- Real devnet bets: combo #1, #3, #4 ($2 on Newcastle at 1.79x), #15 resolved Yes.
- Public repo and live site at mestarkris.github.io/wip-market.
- No user counts, testimonials or volume figures exist. Never invent them.

## Product Principles
1. Every headline is a market: if a story has a subject public data can settle, it gets a question within minutes.
2. Show where the answer comes from before money goes in.
3. One tap to pick, one button to place, no claim step to get paid.
4. Honest odds: the price shown is the price locked; voids refund in full.
5. Test money stays obviously test money.

## Accessibility & Inclusion
WCAG AA contrast on the dark ground, visible keyboard focus, reduced motion respected (no celebration movement, color changes only).
