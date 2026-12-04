# Demo script (≤ 2 minutes)

Setup (before recording): engine, keeper and web running; a funded Phantom wallet on devnet with test USDC
(use "get test USDC" in the header). Admin token entered on /admin.

1. **News → market (0:00–0:30).** Show the feed: real stories from CoinDesk, The Block, TechCrunch… grouped
   into storylines with stage badges. Open /admin: the AI drafted a confirmation market from a rumour
   ("Will an official source confirm…?"). Click **Approve**. Within ~20 s the keeper opens it on pm-AMM
   (link to the account on Explorer).
2. **Trade (0:30–0:55).** Open the market. Buy YES for $10: the quote shows "$10 → $X if YES wins" and the
   price after the buy. Approve in Phantom. The chart updates; gold markers show the news behind each move.
3. **Story Slip (0:55–1:15).** Add a market from a different storyline to the slip. Try adding a second leg
   from the same story: it's blocked (correlated). Place both legs with one wallet approval.
4. **Resolution and follow-up (1:15–1:45).** On /admin, "Ask AI resolver" (or propose with evidence). The
   proposal shows evidence and a dispute window. Finalize → the keeper settles on-chain → the follow-up market
   ("If confirmed, will it close by…?") unlocks and opens automatically. The first source's reliability
   score updates on /sources.
5. **Claim (1:45–2:00).** Claim winnings from the market page. Close: *"The news breaks, the market opens.
   Built on Solana with pm-AMM."*

Use short (10–15 min) DEMO markets from the admin form for steps 4–5 so they expire during recording.
