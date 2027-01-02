# What the finished version 3 game says (2 Jan 2027)

The real game of 15 Dec 2026 – 2 Jan 2027: 14 seats, 210 worlds, 15.6 game days, won by an alliance of 8 (Leigh held 159 worlds). From the owner's balance downloads of
30 Dec (day 12.7) and 2 Jan (day 15.6, the end). **The downloads are not in the repo** (114 and 149 MB): ask him to attach the last one. Run `tools/payback.mjs` on it. His wish:
"how long it took for particular strategies to pay off in the real game that will be extremely useful for version 4 balancing". Nothing here is a decision: options are his to choose.

## How long things took to pay off

| Strategy | Paid back in | Money doubled every | Who, and how sure |
|---|---|---|---|
| Big merchant (88 holds, 679k a shipyard) on a 4-world loop of 7.7 h | 15 h | 8.5 h | Leigh. Worked out from his trips; his real payouts doubled every ~8.4 h from day 8.0 to 10.5 |
| Merchants on very long routes (21–37 worlds, 51–92 h) | 54–94 h | 14–20 h | Tiff |
| One-hold merchants, 7 worlds / 4 worlds | 31 h / 44 h | 17 h / 29 h | Grinny & Chips |
| One-hold merchant, 2 worlds with nothing to match | 255 h | 176 h | Flamesoldier |
| Domes and cloning vats | priced for 40 h | tax + royalties doubled every 16–17 h, days 3–9 | Lil Juana (Liberation: births x2), while his worlds went 12 -> 26 |
| Domes and vats, other players | priced for 40 h | 18–25 h (Ciggith, Flamesolider, Goo), 32–46 h (Leigh, Eni) | the payback of single domes / vats was not recorded |
| Warships, paid back by bounty | never to 2.8x | – | Ciggith 2.76, Eni 2.03, Flamesoldier 1.23, Alexander 0.73, Flamesolider 0.44, Goo 0.03 credits of bounty a credit spent |

## What broke the economy

1. **Merchants had no ceiling.** A trip pays by the hold, a world takes any number of merchant shipyards, and more ships on a route never pay less each. Leigh: 351k credits on day 7.0, a payout
   of 138M on day 8.0, 19B on day 10.5; 43 million merchant shipyards and 7.19T a departure at the end. 243T of his 244T came from trade. Everyone else's trade together: about 3B.
2. **Merchants' cloning vats ignore housing.** Leigh's tax + royalties went from 4.25M to 6.88B an hour in 4 hours (day 11.17 -> 11.33 and the hour before it): 6.95B clones, more than twice his housing (2.99B).
3. **Gifts of credits have no limit.** 10.1T given away by Leigh, 1T each to most of his side in the last days: 190,000 to 617,000 shipyards appeared in hours.
4. That is also what made battles of millions of ships (3.4M, 8.3M, 643M on the last day), and 84 battles of more than 10 minutes of server time.

## Use with care

- Weapon totals in the download ("value destroyed per credit fielded") are swamped by the last days' fleets that hardly fired. Compare weapons on battles before day ~11, or by `groups` / `lostTo`.
- Merchants' numbers come from trips still on their way at each download, so a route given up earlier is not in them.
- One game, 14 players: a strategy's result is also its player's.

## What the recording doesn't have (worth adding before the next real game)

- **When things were bought**: there are totals by kind (`world.money`) and hourly credits, no line for each purchase. So the payback of one player's first domes, vats or shipyards can only be estimated.
- **Hourly trade**: the snapshots' `income` is tax + royalties only; no trade, tolls or bounty, no merchant shipyards, citizens, housing, domes or vats.
- Older log entries (the save keeps the last 800: days 8.1–15.6 in the two downloads together), and trips already home.
- Battles (1,869), hourly snapshots (375), admirals' moves (17,087), all designs and the whole final save are complete from the start of the game.
