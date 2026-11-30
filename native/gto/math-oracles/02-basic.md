# 17 个基础输入

座位从 0 编号，除 ICM 题外数字单位为筹码。EV 是整手净收益，最佳响应只利用本人的底牌和公开信息。

### hidden-hand-best-response · 锁定范围下的信息集最佳响应

输入 `tests/examples/river/hidden-hand-best-response.spot.gto`。

决策点：公共牌 2c 3d 7h 8s 9c，座位 0 行动。整手投入 [10, 10]，底池 20。

锁定 AA 总下注、JJ 以 1/4 下注。下注概率 5/8；看见下注后 JJ 的后验为 1/5。KK 的跟注 EV=(1/5−4/5)×20=−12，弃牌 EV=−10；其最佳响应整手 EV=(5/8)(−10)+(3/8)(10)=−5/2。

锁 AA 下注 1、JJ 下注 1/4。KK 见下注总弃；见过牌只能过牌。按锁内可行偏离计算最佳响应。

逐座净 EV 为 **[5/2, -5/2]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check, raise_to:10。

### polarized-bet-10 · 极化范围与抓诈唬

输入 `tests/examples/river/polarized-bet-10.spot.gto`。

决策点：公共牌 2c 3d 7h 8s 9c，座位 0 行动。整手投入 [10, 10]，底池 20。

底池 P=20、下注 b=10。令弱牌下注率 x、对手跟注率 c。JJ 的下注增益 20(1−c)−bc=0；KK 的跟注增益 [(20+b)x−b]/(1+x)=0。解得 x=1/3、c=2/3；首位强牌多赢 bc，概率为 1/2，整手净 EV=10/3。

AA 必下注；JJ 下注 1/3、过牌 2/3；面对下注的 KK 跟注 2/3、弃牌 1/3。

逐座净 EV 为 **[10/3, -10/3]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check, raise_to:10。

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| AsAh | check 10，raise_to:10 50/3 |
| JhJd | check -10，raise_to:10 -10 |

### polarized-bet-20 · 极化范围与抓诈唬

输入 `tests/examples/river/polarized-bet-20.spot.gto`。

决策点：公共牌 2c 3d 7h 8s 9c，座位 0 行动。整手投入 [10, 10]，底池 20。

底池 P=20、下注 b=20。令弱牌下注率 x、对手跟注率 c。JJ 的下注增益 20(1−c)−bc=0；KK 的跟注增益 [(20+b)x−b]/(1+x)=0。解得 x=1/2、c=1/2；首位强牌多赢 bc，概率为 1/2，整手净 EV=5。

AA 必下注；JJ 下注 1/2、过牌 1/2；面对下注的 KK 跟注 1/2、弃牌 1/2。

逐座净 EV 为 **[5, -5]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check, raise_to:20。

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| AsAh | check 10，raise_to:20 20 |
| JhJd | check -10，raise_to:20 -10 |

### polarized-bet-5 · 极化范围与抓诈唬

输入 `tests/examples/river/polarized-bet-5.spot.gto`。

决策点：公共牌 2c 3d 7h 8s 9c，座位 0 行动。整手投入 [10, 10]，底池 20。

底池 P=20、下注 b=5。令弱牌下注率 x、对手跟注率 c。JJ 的下注增益 20(1−c)−bc=0；KK 的跟注增益 [(20+b)x−b]/(1+x)=0。解得 x=1/5、c=4/5；首位强牌多赢 bc，概率为 1/2，整手净 EV=2。

AA 必下注；JJ 下注 1/5、过牌 4/5；面对下注的 KK 跟注 4/5、弃牌 1/5。

逐座净 EV 为 **[2, -2]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check, raise_to:5。

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| AsAh | check 10，raise_to:5 14 |
| JhJd | check -10，raise_to:5 -10 |

### royal-board-nlhe · 强制过牌与摊牌

输入 `tests/examples/river/royal-board-nlhe.spot.gto`。

决策点：公共牌 As Ks Qs Js Ts，座位 0 行动。整手投入 [10, 10]，底池 20。

五张牌面构成皇家同花顺，每人获 10，再各扣投入 10。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[0, 0]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### royal-board-plo4 · 强制过牌与摊牌

输入 `tests/examples/river/royal-board-plo4.spot.gto`。

决策点：公共牌 As Ks Qs Js Ts，座位 0 行动。整手投入 [10, 10]，底池 20。

必须使用两张底牌，9♠8♠ 配 Q♠J♠T♠ 成 Q 高同花顺，赢 20。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[10, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### royal-board-plo5 · 强制过牌与摊牌

输入 `tests/examples/river/royal-board-plo5.spot.gto`。

决策点：公共牌 As Ks Qs Js Ts，座位 0 行动。整手投入 [10, 10]，底池 20。

必须使用两张底牌，9♠8♠ 配 Q♠J♠T♠ 成 Q 高同花顺，赢 20。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[10, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### side-pots-4-10-16 · 强制过牌与摊牌

输入 `tests/examples/river/side-pots-4-10-16.spot.gto`。

决策点：公共牌 2c 3d 7h 8s 9c，座位 1 行动。整手投入 [4, 10, 16]，底池 30。

主池 3×4=12 归 AA；边池 2×(10−4)=12 归 KK；无人跟注的 16−10=6 退 QQ。分别减去投入 4、10、16。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[8, 2, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### ten-way-flop · 强制过牌与摊牌

输入 `tests/examples/flop/ten-way-flop.spot.gto`。

决策点：公共牌 2c 3d 7h，座位 0 行动。整手投入 [10, 10, 10, 10, 10, 10, 10, 10, 10, 10]，底池 100。

各人已投 10，总池 100。最终公共牌固定，两副 AA 并列，每人分 50，净得 40。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[40, -10, -10, -10, -10, 40, -10, -10, -10, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### ten-way-preflop · 十人翻前，一个活盲注

输入 `tests/examples/preflop/ten-way-preflop.spot.gto`。

决策点：公共牌 尚未发牌，座位 0 行动。整手投入 [10, 10, 10, 10, 10, 10, 10, 10, 10, 10]，底池 100。

座位 0 与 5 都补 1，其他未付本街 1 的弱牌弃牌，9 已付 1 可过牌。结算时 0/5 整手各投 11，其余各投 10。主池 100 拆 50/50；两人各追加的 1 组成边池 2，各自收回 1。跟入的 AA 各获 51−11=40。弱牌一旦付 1 继续便确定少赚 1。

沿均衡路径：0、5 跟注；1、2、3、4、6、7、8 弃；9 过牌。后续街全部过牌。

逐座净 EV 为 **[40, -10, -10, -10, -10, 40, -10, -10, -10, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：fold, call。

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| AsAh | fold -10，call 40 |

### ten-way-river · 强制过牌与摊牌

输入 `tests/examples/river/ten-way-river.spot.gto`。

决策点：公共牌 2c 3d 7h 8s 9c，座位 0 行动。整手投入 [10, 10, 10, 10, 10, 10, 10, 10, 10, 10]，底池 100。

各人已投 10，总池 100。最终公共牌固定，两副 AA 并列，每人分 50，净得 40。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[40, -10, -10, -10, -10, 40, -10, -10, -10, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### ten-way-turn · 强制过牌与摊牌

输入 `tests/examples/turn/ten-way-turn.spot.gto`。

决策点：公共牌 2c 3d 7h 8s，座位 0 行动。整手投入 [10, 10, 10, 10, 10, 10, 10, 10, 10, 10]，底池 100。

各人已投 10，总池 100。最终公共牌固定，两副 AA 并列，每人分 50，净得 40。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[40, -10, -10, -10, -10, 40, -10, -10, -10, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### three-way-all-in · 强制过牌与摊牌

输入 `tests/examples/river/three-way-all-in.spot.gto`。

决策点：公共牌 2c 3d 7h 8s 9c，座位 0 行动。整手投入 [10, 10, 10]，底池 30。

三家各投 10；一对 A 胜出，获 30−10=20。座位 2 已全下，只剩两条过牌策略行。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[20, -10, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### three-way-odd-chip · 强制过牌与摊牌

输入 `tests/examples/river/three-way-odd-chip.spot.gto`。

决策点：公共牌 As Ks Qs Js Ts，座位 0 行动。整手投入 [10, 10, 10]，底池 31。

外部死钱 1 与三人的 30 入池；三人并列，31=3×10+1，余下 1 依输入先给座位 0。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[1, 0, 0]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### three-way-river · 强制过牌与摊牌

输入 `tests/examples/river/three-way-river.spot.gto`。

决策点：公共牌 2c 3d 7h 8s 9c，座位 0 行动。整手投入 [10, 10, 10]，底池 30。

三家各投 10；一对 A 胜出，获 30−10=20。三名玩家均过牌。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[20, -10, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### turn-two-rivers · 强制过牌与摊牌

输入 `tests/examples/turn/turn-two-rivers.spot.gto`。

决策点：公共牌 2c 3d 7h 8s，座位 0 行动。整手投入 [10, 10]，底池 20。

Kc 与 9c 各 1/2；AA 的净收益分别 −10 和 +10，均值 0。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[0, 0]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

### weighted-blocker · 强制过牌与摊牌

输入 `tests/examples/river/weighted-blocker.spot.gto`。

决策点：公共牌 2c 3d 7h 8s 9c，座位 0 行动。整手投入 [10, 10]，底池 20。

(AA,AK) 共用 As，被剔除。余下 (AA,JJ)、(QQ,AK)、(QQ,JJ) 的未归一化权重为 1、3、1；三项均由座位 0 赢得底池 20。

在有决策的节点唯一合法动作 check，概率 1。

逐座净 EV 为 **[10, -10]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：check。

