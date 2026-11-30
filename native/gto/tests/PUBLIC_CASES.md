# Published equilibrium benchmarks

From the project root, after building, run `(cd build && ctest -C Release -R public_bench --output-on-failure)`. The script checks the full and compact C++ implementations on their supported player counts with no network dependency. The analytic fixtures use 12,000 CFR+ iterations and the GTO Mentor comparison uses 2,000.

| Input | Game represented | Reference |
|---|---|---|
| [wizard-polar.spot.gto](examples/river/wizard-polar.spot.gto) | River 22233, 10-chip pot, 10 behind. The first player has equal weights on AA and QQ, the second holds KK. Either can bet when checked to and the only size is all-in. | [GTO Wizard, How to solve toy games, Polarized vs Bluff Catcher](https://blog.gtowizard.com/how-to-solve-toy-games/) |
| [wizard-weighted.spot.gto](examples/river/wizard-weighted.spot.gto) | Same board, 10-chip pot, a single bet of 7, AA:QQ weights 5:6 versus KK. One combo per rank represents the equivalent suit permutations. | [GTO Wizard, How to solve toy games, Quiz](https://blog.gtowizard.com/how-to-solve-toy-games/) |
| [kuhn.spot.gto](examples/river/kuhn.spot.gto) | Each seat antes 1 and can bet 1. Each rank J, Q or K is represented by one physical pocket pair common to both ranges. Card removal forbids duplicate ranks. All six ordered deals are equally likely, with the same showdown ordering, information sets, actions and payoffs as two-player Kuhn poker. | [Hoehn, The Effectiveness of Opponent Modelling in a Small Imperfect Information Game, §2.4](https://poker.cs.ualberta.ca/publications/hoehn.msc.pdf) |
| [kuhn-three.spot.gto](examples/river/kuhn-three.spot.gto) | Three players ante 1 each, share 4 ranks from J through A, and can bet 1. The 24 ordered deals match three-player Kuhn poker. | [Szafron, Gibson and Sturtevant, AAMAS 2013, Tables 1–3](https://www.ifaamas.org/Proceedings/aamas2013/docs/p247.pdf) |
| [mentor-river.spot.gto](examples/river/mentor-river.spot.gto) | NLHE river Ks 7d 2c 4h 9s. Top-pair range (27 combos) vs a polar range (39 combos). Pot 20bb, stacks 60bb. | [GTO Mentor’s published solver run, “A solved river”](https://www.gtomentor.com/insights/river-strategy-poker-guide) |

The first game targets AA bet 1, QQ bet 1/2 and KK call 1/2. Its net first-player EV is +2.5. At the river the same player's expected receipts after payment of any new bets are 7.5, including the pot already invested by both players. The CLI also subtracts the 5 chips that player put into the initial pot.

The weighted game targets AA bet 1, QQ bet 35/102 and KK call 10/17. Putting the first player's sunk 5 chips back into reported EV gives the corresponding river value. The public quiz specifies the bet size. The fixture permits that size once per line, and sets remaining stacks to 7 to realize the same action tree.

For Kuhn, the first player's EV is −1/18. The first player can open the J with any frequency α from 0 to 1/3. The K then opens with frequency 3α and the Q calls after check–bet with frequency α+1/3. The second player bluffs J after a check at 1/3 and calls a bet holding Q at 1/3. The test checks these relationships, allowing multiple equilibria.

The test allows 1.2 percentage points of frequency residual, 0.1% of the initial pot in EV error, and 0.5% of the initial pot in summed unilateral deviation gain (NashConv). The outputs can be compared across iteration budgets with the CLI's `--iterations` flag.

In the published three-player equilibrium family, let β be the larger of the second seat’s J and Q betting frequencies after the first seat checks. The three seats earn −(1/2+β)/24, −1/48 and (1+β)/24. The regression prints the distance to this family for comparison. It independently evaluates the returned strategy over all 24 deals and enumerates unilateral best responses. It checks the reported seat values against that calculation and requires NashConv at most 0.003 chips. It uses full-tree mode. The paper proves a family of equilibria and does not require every solver to select the same member.

The GTO Mentor fixture gives both seats the same one-bet menu, with no raises or rake. It compares two separate trees, one offering 15bb, the other 60bb. Among the 969 compatible deals the CLI aggregates action frequencies by reach at the decision node and adds 10bb of sunk investment to the IP net profit. Published IP river EVs are 11.15bb and 13.65bb. IP bet frequencies are 55.7% and 68.3%, and OOP call frequencies are 57.2% and 24.9%, respectively. The external publication reports rounded values. The comparison allows 0.015bb EV error and 0.4 percentage points per frequency, plus a 0.03bb NashConv ceiling.

## Trap-range sensitivity experiment

The second GTO Mentor river example lists 44 OOP combinations, and says its original 39-combo IP range also includes all AK and KQ. On Ks 7d 2c 4h 9s this adds 12 AK and 12 KQ combinations, giving **63**. The article reports **60**. It gives the frequency of a check-shove against 15bb, without publishing the full raise menu or whether OOP could lead. These uncertainties prevent an exact-input comparison.

`python3 tests/trap_sensitivity.py build/river-gto --iterations 4000` varies one assumption at a time. It first uses every listed combo, forces OOP to check, and offers only all-in raises. Other runs permit OOP to lead, add a raise-to-30bb option, or remove three suited K9 combos as an example of a 60-combo range. The article gives no reason to select K9s for removal. Each result includes the OOP opening strategy, the IP strategy after check, the OOP response to 15bb, and NashConv in bb. For all runs the 20bb pot, 60bb stack and 6.6/15/30/60bb opening bets are fixed. [Published trap-range solver output](https://www.gtomentor.com/insights/river-strategy-poker-guide)

| Scenario at 4,000 iterations | IP check | IP bet 15bb | IP bet 30bb | OOP fold / call / shove vs 15bb | NashConv (bb) |
|---|---:|---:|---:|---:|---:|
| All 63 listed, OOP must check, raise to 60bb | 14.00% | 74.78% | 11.15% | 49.52 / 33.48 / 17.00% | 0.00102 |
| Allow OOP to lead | 14.01% | 74.99% | 10.98% | 49.52 / 33.47 / 17.01% | 0.00032 |
| Add raise to 30bb | 13.98% | 74.72% | 11.17% | 49.52 / 33.48 / 17.00% | 0.00104 |
| Omit K9s, giving 60 IP combos | 16.76% | 77.29% | 5.93% | 48.63 / 34.17 / 17.20% | 0.00181 |
| Published, original menu and exact combo list unavailable | 16.5% | 73.9% | 9.6% | 48.7 / 34.1 / 17.2% | — |

For the first row, reducing the budget to 256 iterations gives 49.70% for IP's 15bb bet and NashConv 0.14082bb. Every frequency is conditional on reaching its public node. The table omits the smaller bet and IP shove columns.
