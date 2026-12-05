# Product strategy

## The bet

Prediction markets today are curated. A team chooses a few hundred questions, and anything that happens outside that list cannot be bet on. Sportsbooks are the opposite: thousands of events, instant odds, one tap to bet, but only for sport.

WIP MARKET takes the sportsbook's speed and puts it on the news. Every story that arrives gets a question within minutes, and every question settles itself from public data.

## Who it is for

| Audience | Situation | What they need from the first minute |
| --- | --- | --- |
| News follower with a wallet | Evening, phone, scrolling headlines or watching a game | A headline they care about, odds they understand, a bet placed in three taps |
| Sports bettor | Already uses a sportsbook | Familiar layout: categories on the left, odds buttons, slip on the right |
| Hackathon judge | Two minutes, desktop | See the mechanism: story in, question out, bet paid on-chain |

## Why it wins

1. **Coverage.** Questions on every story, not a curated list. The long tail of news is the inventory.
2. **Settlement by data, not by vote.** Each question names its source when it opens (ESPN, Yahoo, CoinGecko, Wikipedia). No dispute committee, no oracle tokens. Undecidable means void and refund.
3. **Sportsbook ergonomics.** Decimal-style multipliers, one slip for singles and combos, odds that move with money, automatic payout.
4. **Zero running cost.** Free data, free hosting. Margin comes from a 5% combo edge, not from infrastructure.

## The loop

1. **Arrive** from a shared slip link or a headline.
2. **Fund** with one button: 1,000 test USDC from the faucet.
3. **Pick** by tapping odds on any story; combos multiply.
4. **Place**: one signature, stake goes to the house with a memo.
5. **Watch**: odds and results update live; the wins ticker shows everyone's payouts.
6. **Get paid** automatically, celebrated once with the win card.
7. **Share** the slip, which brings the next visitor to step 1.

## Interface strategy

The interface borrows the sportsbook's grammar because bettors already know it, and adds what only a news market has:

- **Event rows, not article cards.** Each story is a row with its photo, headline, closing time, settlement source and odds buttons. Scanning 20 stories takes seconds.
- **Settlement source on every question.** The small source tag (ESPN, Yahoo close, CoinGecko, Wikipedia) is the trust signal that replaces a dispute window.
- **The slip is always one tap away.** Right rail on desktop, spring sheet on mobile, persistent bottom bar.
- **Wins are loud, everything else is quiet.** Gold and motion are spent on payouts; the rest of the screen stays calm so odds read instantly.

## What we measure (once real traffic exists)

- Headline to first pick, in seconds.
- Share of stories with at least one open question.
- Slips placed per connected wallet.
- Share of bets settled by data versus voided.
- Shared slip links opened.

No figures exist yet; none are claimed.

## After the hackathon

1. Settle more subjects: weather (Open-Meteo), election results, box office.
2. Live in-game odds for matches already on ESPN.
3. Cash out before settlement on house bets.
4. Mainnet only after a legal review per region; the devnet build never takes real money.
