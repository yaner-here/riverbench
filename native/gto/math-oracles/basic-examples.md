# 手工对拍局面

每个文件都可直接传给 river-gto。所有 EV 均按原座位编号，筹码单位与输入相同。

| 文件 | 关键输入与预期 |
|---|---|
| [three-way-river.spot.gto](../tests/examples/river/three-way-river.spot.gto) | 三人河牌。仅可过牌，净 EV [20,-10,-10]。切换 compact 应报 unsupported_mode。 |
| [three-way-all-in.spot.gto](../tests/examples/river/three-way-all-in.spot.gto) | QQ 已全下。仍能争底池，只剩两个行动者。compact 仍应拒绝。 |
| [side-pots-4-10-16.spot.gto](../tests/examples/river/side-pots-4-10-16.spot.gto) | 三人已付 4/10/16。短码 AA 拿 12，KK 拿边池 12，QQ 退回 6，最终净 EV [8,2,-10]。 |
| [weighted-blocker.spot.gto](../tests/examples/river/weighted-blocker.spot.gto) | 两边权重相乘，排除冲突的 AsAh 对 AsKs；根牌 AsAh 与 QsQh 的概率分别为 1/5 和 4/5。 |
| 皇家同花顺牌面（[NLHE](../tests/examples/river/royal-board-nlhe.spot.gto)、[PLO4](../tests/examples/river/royal-board-plo4.spot.gto)、[PLO5](../tests/examples/river/royal-board-plo5.spot.gto)） | 同一张皇家同花顺公共牌面。NLHE 公平分池；两组 Omaha 中座位 0 用 9s 8s 配 Qs Js Ts 赢得底池。 |
| 十人翻后（[翻牌](../tests/examples/flop/ten-way-flop.spot.gto)、[转牌](../tests/examples/turn/ten-way-turn.spot.gto)、[河牌](../tests/examples/river/ten-way-river.spot.gto)） | 10 人固定底牌，有界牌堆，翻后均只可过牌。0 号与 5 号各得毛收入 50，净收益 40。其余座位净收益 -10。 |
| 极化下注（[5](../tests/examples/river/polarized-bet-5.spot.gto)、[10](../tests/examples/river/polarized-bet-10.spot.gto)、[20](../tests/examples/river/polarized-bet-20.spot.gto)） | 底池 20，首位等权持 AA/JJ，对手固定 KK。首位有一个下注额，对手只能过牌回应过牌。具体混频与 EV 见下表。 |
| [hidden-hand-best-response.spot.gto](../tests/examples/river/hidden-hand-best-response.spot.gto) | 首位锁定 AA 必下注、JJ 以 1/4 下注。对手见到下注时应弃牌；最佳响应 EV 为 -2.5。 |
| [river-lp-blockers.spot.gto](../tests/examples/river/river-lp-blockers.spot.gto) | 含底牌冲突和加注的两人河牌，由独立线性规划核对均衡值。 |

| 下注额 b | AA 下注率 | JJ 下注率 | 面对下注 KK 跟注率 | 首位净 EV |
|---:|---:|---:|---:|---:|
| 5 | 1 | 1/5 | 4/5 | 2 |
| 10 | 1 | 1/3 | 2/3 | 10/3 |
| 20 | 1 | 1/2 | 1/2 | 5 |

推导：JJ 放弃下注时摊牌必输，下注相对于放弃的增益为 (1−c)·20−c·b，因此跟注率 c=20/(20+b) 时两动作等值。若 JJ 以 x 下注，KK 面对下注时每遇到一份 AA 就遇到 x 份 JJ。跟注相对于弃牌的收益为 [x(20+b)−b]/(1+x)，解得 x=b/(20+b)。初始双方等权胜负、各已投入 10，均衡首位净收益为 cb/2。

隐藏信息回归：下注 10 的锁定样例中，KK 面对下注时只有 1/5 概率领先，跟注相对弃牌会少赚 2 筹码。始终弃牌时 KK 在全部发牌中 5/8 输 10、3/8 赢 10，最佳响应 EV = −2.5。若误让 KK 看见首位底牌，计算值会变成 +1.25，可以直接辨别信息泄漏。

另外三个直接可跑的边界局面：

- [turn-two-rivers.spot.gto](../tests/examples/turn/turn-two-rivers.spot.gto) 固定转牌和双方手牌，只可能发 Kc 或 9c。两方各胜一种结果，逐座 EV 均为 0。
- [three-way-odd-chip.spot.gto](../tests/examples/river/three-way-odd-chip.spot.gto) 三人平分 31 筹码，按默认从座位 0 分奇数筹码的约定，最终净 EV 为 [1,0,0]。
- [ten-way-preflop.spot.gto](../tests/examples/preflop/ten-way-preflop.spot.gto) 在座位 9 留出 1 的活盲注，其他人可弃或跟。该局面用于检验多人翻前和后续发牌。
