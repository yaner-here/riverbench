# 独立验收数据

`answers.json` 保存 CTest 使用的预期动作、逐座收益和容差参考。`certificates/` 保存可独立验算的有理数策略。输入局面位于 `tests/examples/`。

从项目根目录验证证书并按需重建机器可读答案。

```sh
python3 math-oracles/sequence_oracle.py --verify
python3 math-oracles/build_answers.py
```

## 翻前逐手动作概率

[局面文件](../tests/examples/preflop/btn-bb-three-action-mix.spot.gto)从 6 人桌现金局的 BB 决策开始。有效筹码 100BB，BTN 开到 2.5BB，BB 可弃牌、跟注或再加到 11BB。双方使用带权的具体花色范围，发牌限定为五张测试公共牌，转牌保留双方不同的下注尺寸。BB 持 `4c4d` 时，独立序列形式线性规划得到 **弃牌 60.3537%、跟注 14.4231%、加注 25.2232%**。

`certificates/btn-bb-three-action-mix.json.gz` 保存完整策略的有理数概率、各座 EV，以及每手牌在根节点各动作的概率上下界。生成时用 SciPy HiGHS 解两方的线性规划，再把目标固定在最优 EV 附近，逐项最小化和最大化频率。该局根节点的频率区间宽度小于 `1e-6`。CTest 用独立博弈树精确复算证书，再逐项比较 RiverBench 的概率，容差为 **1 个百分点**。

```sh
(cd build && ctest -L reference_preflop_policy --output-on-failure)
python3 tests/scenarios/preflop_action_mix.py --refresh
```

运行测试只需要 Python 标准库。刷新证书需要 SciPy。

## 完整 13×13 翻前矩阵

[`btn-bb-169.json`](certificates/btn-bb-169.json)保存 169 类手牌的弃牌、跟注和加注频率。`rank_order` 决定矩阵行列顺序，主对角线是对子，上三角是同花，下三角是非同花。

[局面文件](../tests/examples/preflop/btn-bb-169.spot.gto)为 6 人桌 100BB，BTN 开到 2.5BB、SB 弃牌，轮到 BB。BB 可弃牌、跟注或加到 11BB。BB 采用全部 1,326 个具体组合，BTN 采用五个带权组合。双方翻后过牌至摊牌，公共牌从独立指定的九张牌中无放回发出。

独立牌力程序枚举每组合法私牌的公共牌，计算双方对彼此策略的严格最佳响应。测试将具体组合按到达该节点的概率加权归入 169 类。例如 `AKs` 汇总其四个同花组合。CFR、CFR+ 和 DCFR 分别核对全部 1,326 个组合及 169 格，每个动作的容差均为 **1 个百分点**。

| 新增牌局 | 翻前行动线 | 决策节点 | 标准答案 |
|---|---|---|---|
| UTG straddle 防守 | UTG straddle 2BB，BTN 开到 5BB，两盲位弃牌 | UTG 弃牌、跟注或加到 18BB | [straddle-defense-169.json](certificates/straddle-defense-169.json) |
| BB 5-bet | BTN 开到 2.5BB，BB 3-bet 到 5.5BB，BTN 4-bet 到 12BB | BB 弃牌、跟注或 5-bet 到 24BB | [five-bet-169.json](certificates/five-bet-169.json) |

两局都从发盲注开始回放，并核对目标座位、筹码、当前下注额和动作菜单。两局沿用九张公共牌候选池和翻后过牌到摊牌的模型。防守方包含全部 1,326 个组合，BTN 使用为测试指定的窄带权范围。

```sh
(cd build && ctest -L preflop_grid169 --output-on-failure)
```
