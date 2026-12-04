# Undervisited Radar

[![Undervisited Radar](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![Rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/jihoonbaee/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![Reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/jihoonbaee/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

A small Node.js program that reads a Roblox game snapshot and ranks the
under-25,000-visit games most likely to pass 100,000 total visits within the
next 30 days.

## Model

Eligible games are those with `visits < 25000`. Established games
(`visits >= 25000`) estimate the platform's daily drift `d` as the median
Theil-Sen slope of each game's `log1p(daily_visits)`.

For every eligible game the pre-release zeros are dropped using
`days_since_release`, leaving the active daily series. Its growth `g` is the
Theil-Sen slope of the active `log1p` values, shrunk toward the platform drift
by `active/20` while the game has fewer than 20 active days, then clipped to
`+/-0.5`. The level `a` is the median of the last seven detrended active
`log1p` values. A large single-day spike that has already turned down replaces
the slope and level with its post-peak slope and last two days.

A damped 30-day projection sums
`exp(a + d*Sp(h) + (g-d)*Sg(h)) - 1` for `h = 1..30`, where `Sp` and `Sg` are
geometric sums with 3-day and 7-day half-lives. The projected future visits
`F` give a margin `m = log((1+F) / (1 + max(1, 100000 - visits)))`.

A ridge logistic on standardized `(m, g)` scores each game; the baked
coefficients are the mean and standard deviation of both features followed by
the three weights in `main.ts`. A game no older than 7 days whose average
session exceeds 25 minutes earns a small staying-power bonus of `0.1` per
minute above the floor, capped at 12 minutes; this reflects the higher breakout
rate of young, long-session games in the practice weeks. Games 60 days or older
(none broke out in the practice data) sort after younger games.

The list length follows the snapshot drift: below `-0.018` the answer is empty
(no breakout week); `-0.018..0` is quiet and picks 2; `0..0.012` is normal and
picks 4; `0.012` and above is viral and picks 10, capped by the number of
eligible games.

The program reads every `*.in` from `MAKEFUN_INPUT_DIR` (default `/input`) and
writes `<id>.out` to `MAKEFUN_OUTPUT_DIR` (default `/output`). It is
deterministic and uses only Node.js built-ins.
