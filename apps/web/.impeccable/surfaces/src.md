---
version: 1
slug: "src"
primary_target: "src"
related_targets: []
---

Scope: the whole web app (feed, story, question, slip, dashboard, sources, admin). Visitor mode: Operate.
Audience and job: news followers with a Solana wallet, betting from a headline in under a minute; judges watching the mechanism.

## Direction contract

THESIS: A sportsbook for the news. Stories are events, questions are markets, odds are big tappable buttons. Refuses the article-card grid of a news site and the chart-first desk of a trading app.

OWN-WORLD: Night stadium slate. Deep blue-slate ground (#0f1b25), raised panels in two blue-grey steps, hairlines from the ink at 8%. One signal green (#2fe07a) for odds, picks and the place-bet action; gold (#f5c451) only for won money; coral (#ff6166) for No and errors. Manrope for interface, Barlow Condensed 600 for headlines, scores and payouts. Odds buttons are solid panel-2 tiles with the multiplier right-aligned; selected tiles fill green-tinted with a green ring. Authored SVG category emblems on duotone slate plates stand in for missing photos.

STORY: The visitor sees live stories as rows with odds, taps one, watches the slip count up the payout, places, and later sees a gold win card.

FIRST VIEWPORT: Left rail 240px (logo, Lobby, categories with emblems and open counts, My bets). Center: a lead banner, photo bleeding right, headline in condensed type, its odds tiles inline; below, a category strip and event rows grouped by category. Right rail 360px: the bet slip, ticket-shaped with a perforated stub. Wallet balance pill and Get test USDC top right.

FORM: Sportsbook lobby, position 1 of 1. seed: none (pinned) — "Night casino, green odds", "close to stake.com and mixture of some gambling ui interface".

Signature interaction: odds tiles flash green or coral with an arrow when the price moves; a tapped tile springs into the slip and the payout counts up.
Motion grammar: springs for slip and sheet (bounce 0.15), 160ms ease-out for presses, one staggered entrance for rows on first load, gold coin burst for wins only.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
