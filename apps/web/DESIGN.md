# Design system: WIP MARKET

A sportsbook for the news, in daylight. White cards sit on a mist blue-grey page with navy ink so the odds read instantly; color is spent on picks (green) and money won (gold).

## Color (tokens in `src/index.css` `@theme`)

| Token | Hex | Role |
| --- | --- | --- |
| `bg` | #eef2f6 | Page ground (mist) |
| `sunk` | #eef2f6 | Inputs and wells inside white cards |
| `panel` | #ffffff | Groups, cards, slip, rail, header |
| `panel-2` | #edf1f5 | Odds tiles, slip picks, segmented controls |
| `panel-3` | #e0e7ee | Hover and active steps |
| `line` / `line-strong` | ink at 8% / 16% | Hairlines between rows |
| `ink` / `ink-2` / `muted` | #0f1b25 / #45566a / #5b6c7e | Text roles: primary, secondary, meta |
| `accent` | #087a41 | Odds selection, place bet, open status, focus ring |
| `gold` | #8f6200 | Money won or extra money: win card, wins ticker, won stat, share card, boosted odds and streaks. Also "Unconfirmed" stage |
| `no` | #c8283a | No side, errors, losses |

Depth comes from surface steps, not borders. One floating shadow, `--shadow-float`, for the sheet, win card and toasts.

## Type

- **Manrope** 400–700: all interface text and every number (tabular figures through `.font-mono` / `.tnum`; there is no monospace face).
- **Barlow Condensed** 600–700, uppercase: page titles, the lead headline, odds totals, payouts, stats.
- Sizes: 11 meta, 13 tile and slip text, 15 body and event headlines, 20–24 slip totals, 32–48 display.

## Components

- **Rail** (lg+, 240px): logo, All stories, categories with lucide icons and open counts, account links, devnet note.
- **Bottom tab bar** (below lg): Stories, Sports, Slip (badge), My bets, Sources.
- **Balance pill**: sunk well with balance, attached green `+` faucet button.
- **Lead banner**: photo bleeds from the right under a panel-colored fade; display headline; first question's tiles.
- **Category group**: panel with a 48px header (icon, name, open count, View all) and divided event rows.
- **Event row**: 112px thumbnail, byline (Open dot, category, outlets, time), bold headline, then the question with its source tag and tiles.
- **Odds tile**: panel-2, label left, multiplier right in bold. Selected: green tint plus 1.5px inset green ring. Flashes green (shorter) or coral (longer) with an arrow for 1.2s when the price moves.
- **Source tag**: sunk chip with a database icon naming the settling data (ESPN score, Yahoo close, CoinGecko, Wikipedia readers).
- **Bet slip**: header with count badge, picks as panel-2 cards, perforated ticket edge, stake well, presets, display-type odds and payout, green place button and share button.
- **Toolbar**: search field (panel, search icon), sort buttons (Trending, Closing soon, New, Most bet) and a
  two-way odds switch, "2.10x" or "48%". The format choice is remembered per browser.
- **Option rows**: a question with three or more options lists them as rows (full name, chance, odds button 96px
  wide) so long names never truncate; two options stay side-by-side tiles. Settled questions fold into
  "Settled (N)", open by default when nothing on the story is still open.
- **Question header stats**: "12 bets · $86" with a people icon beside the source tag and time left.
- **Question page** (`/q/:id`): display-type title, leading odds in display green, a step chart of each option's
  chance (leader in accent, others in neutral steps, 24h / 7d / All), option rows, "How it settles" (closes,
  settled from, if it can't be settled, full rules), a four-step timeline, and Activity / News tabs. The slip
  sits beside it on wide screens.
- **Stake presets** add to the stake (+$1, +$5, +$10, +$25) and Max fills to the wallet or payout cap.
- **Pulse strip**: sunk band with a live dot, open questions and their leading multiplier moving left at a slow
  linear pace (80s a loop); pauses on hover or focus, scrolls by hand under reduced motion.
- **Question of the day**: category-group header with a gold "Odds boost" chip; the boosted tile shows the old
  multiplier struck through and the new one in gold; a free-pick row of pill buttons under a hairline.
- **Lucky slip** (inside the empty slip): three sunk reels; on spin each cycles through real questions with a 1.5px blur and lands in
  turn (650, 950, 1250ms), then the picks join the slip. Reduced motion lands at once.
- **Today row** (All stories): question of the day beside the flash board, which lists coins as rows there.
- **Flash board**: one panel-2 card per coin with a display ticker, strike, mm:ss to the betting cut-off and a
  thin green bar draining to the deadline.
- **Illustrations** (`src/components/Art.tsx`): authored SVG scenes per category on a slate plate (lectern and ballot, coin stack, bar chart and note, chip, towers and briefcase, clapperboard and star, goal and ball, front page), a blank ticket for empty states, a gold coin stack for wins.

## Motion

- Presses: `.press`, scale 0.97, 160ms `--ease-out` (cubic-bezier(0.23, 1, 0.32, 1)).
- First load: `.stagger` rows rise 6px, 40ms apart, capped at 200ms.
- Slip: picks spring in (0.4s, bounce 0.15) and slide out right in 160ms; mode switch uses a shared-layout pill; payout and odds count to new values in 450ms; the place button's label crossfades with a 2px blur.
- Sheet (phone): springs up from the bottom, closes on a flick of the handle or Escape; exit 220ms on the drawer curve.
- Win: card springs in (bounce 0.3), a coin flips once, gold and green confetti falls once, two-note chime (mutable).
- `prefers-reduced-motion`: Motion runs with `reducedMotion="user"`; CSS durations drop to 0 and confetti hides.

## Rules

- Green means "you can act" or "picked"; gold means "money you won or extra money on offer". Never swap them.
- No gradients on chrome; gradients live only inside illustrations and the banner photo fade.
- Every question shows the data that settles it.
- Copy: sentence case, no exclamation marks, no trailing periods on labels.
