# Pre-implementation acceptance cases

These expected results were written by the coordinator before either implementation or testing started. Seat numbers are zero based. Chip EV is net of all contributions. Unless specified, use NLHE, no rake, no open bets or raises, board 2c 3d 7h 8s 9c, check through, and sufficient chips behind. Each active seat starts with 10 committed and zero on this street.

| ID | Input | Hand-derived expectation |
|---|---|---|
| R1 | AA vs KK vs QQ, all live, first seat 0 | Three one-action rows, EV (20,-10,-10), BR equals EV, NashConv 0. Compact rejects. |
| R2 | Same but seat 2 all-in | Two one-action rows, EV unchanged, Compact rejects. |
| R3 | Six seats, live seats 1=KK and 5=AA. Total paid by seats in order 2,10,1,4,3,10; others folded. | Pot 30; EV (-2,-10,-1,-4,-3,20). Compact preserves indices. |
| R4 | Committed 4,10,16; strengths AA,KK,QQ; seat 0 all in. | Main 12 to 0, side 12 to 1, refund 6 to 2; EV (8,2,-10). |
| R5 | Royal-flush board As Ks Qs Js Ts, three live hands, 10 each, one external dead chip, odd chip first=1. | All tie, gross 10,11,10; net (0,1,0). |
| R6 | Board as R1, As Ah weight 3 or Qs Qh weight 1 vs Ks Kh. | EV (5,-5); equity (3/4,1/4) before conditioning on own hand. |
| R7 | Board as R1; seat 0 As Ah (1) or Qs Qh (1); seat 1 As Ks (3) or Jd Jh (1). | AA/AK blocked; remaining weights 1,3,1. Both pairs beat either opponent. EV (10,-10), root own-hand reaches 1/5 and 4/5. |
| R8 | Turn 2c 3d 7h 8s, As Ah vs Ks Kh, next card from Kc or 9c. | KK wins Kc and loses 9c. EV (0,0), two river outcomes, no regret. |
| R9 | NLHE, board as R5, hands 2c 3c vs Ah Ad. | Board plays, (0,0). |
| R10 | PLO4, board as R5; 9s 8s 2c 3c vs Ah Ad 4c 5c. | First makes a straight flush with Qs Js Ts; second cannot play the board. EV (10,-10). |
| R11 | PLO5 as R10, add 6d and 7d respectively. | EV (10,-10). |
| R12 | Board as R1; opener As Ah or Jh Jd equally weighted vs Ks Kh. Only seat 0 may open for 5; seat 1 can only check back or fold/call. | Value bets 1; bluff bets 1/5; defender calls 4/5; seat 0 EV 2. |
| R13 | Same as R12, bet 10. | Value bets 1; bluff bets 1/3; defender calls 2/3; seat 0 EV 10/3. |
| R14 | Same as R12, bet 20. | Value bets 1; bluff bets 1/2; defender calls 1/2; seat 0 EV 5. |
| R15 | Lock R14 opener to bet both hands 100%. | Defender calls 1, EV (0,0) in the constrained game. |
| R16 | R1 with rake 10%, cap 2, flop seen. | Net (18,-10,-10); sum -2. |
| R17 | Facing price 10, previous full increment 10, street investment 0, candidates to 15,20,30, deep. | fold/call/raise-to-20/raise-to-30. With only 15 behind, all-in to 15 legal. |
| R18 | Previous actor called 10, last full increment 10. Following short all-in to 15. | Previous caller may fold/call only. Two intervening short raises taking price to 20 cumulatively reopen. |
| R19 | PLO, pot includes 20 already in middle, facing 10, own street payment 0. | After calling pot 30, max raise-to 40. Reject 41. |
| R20 | Ten holders per attachment on fixed board/deck, all pass postflop. | AA ties AA at seats 0 and 5, net (40,-10,-10,-10,-10,40,-10,-10,-10,-10) on each postflop street if all 10 already paid. Preflop separately verify normalize/shape and conservation with one-chip live blind. |
| R21 | 11 seats; duplicate board card; no compatible ranges; illegal replay; deliberately tiny cap. | invalid_input; invalid_input; no_legal_deal; illegal_history; budget_exceeded respectively. |
| R22 | Heads up same initial stacks 100, prizes 70/30, both pay 10, AA beats KK without further betting. | ICM value 52/48 in final stack vector (110/90), baseline 50 each. If reporting delta, (+2,-2); document convention. |

For R12–R14 let P=20, b be the bet, x be the low hand's betting frequency and c the calling frequency. The bluff gains (1-c)P-cb over checking. A call gains [x(P+b)-b]/(1+x) over folding. Thus c=P/(P+b), x=b/(P+b). Value always bets; each of the equally likely hands contributes c*b/2 extra on average in total (the bluff's EV is unchanged). Report mean seat-0 net EV c*b/2. Deterministic tolerance 1e-8, mixed frequency absolute tolerance 0.02, mixed EV tolerance 0.05 chips and NashConv <=0.10 chips for these three small games. Best responses in a locked game must specify whether the responding player may violate their own lock.
