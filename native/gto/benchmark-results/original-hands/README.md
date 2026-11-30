# 20 条原创牌谱的独立对拍
每条牌谱从强制盲注开始回放，随后在指定节点求解。五种桌型各有一局翻前、翻牌、转牌、河牌，共 14 局 Cash、6 局采用独立筹码模型（ICM）的 MTT。所有节点均指定合法底牌范围、组合权重和可用下注尺度。相同输入分别运行 v1.2.0 与 v1.3.0。公开网站原有题另行校准，未计入这 20 局。

后续版本保留本页的 CFR+ 基线。三种算法逐局对照及新增多人 limp 底池见 [逐局解读与全算法测试](algorithms.md)。

## 逐局结果

按决策街浏览输入：[翻前](../../tests/examples/preflop/)、[翻牌](../../tests/examples/flop/)、[转牌](../../tests/examples/turn/)和[河牌](../../tests/examples/river/)。第 21 局的[回放](../../tests/examples/turn/hand-21-6p-limped-turn.replay.gto)与[局面](../../tests/examples/turn/hand-21-6p-limped-turn.spot.gto)也位于转牌目录。

点击编号可读从盲注起的完整牌谱，点击“局面”可读直接求解输入。“在池”含已经全下的玩家。EV 为目标座位在该模型中的净收益，Cash 用筹码，MTT 用奖金单位。NashConv 为所有玩家各自单独改变策略能增加的收益之和，越小越接近均衡。“≈0”表示绝对值低于 1e−10。参考 EV 的来源随局面变化，见表后说明。

| 牌谱 / 输入 | 桌型 / 在池 | 街 / 赛制 | 到达节点的行动 | 参考 EV | 新版 EV | NashConv 旧 → 新 | NashConv 上限 |
|---|---:|---|---|---:|---:|---:|---:|
| [01](../../tests/examples/preflop/hand-01-2p-facing-5bet-shove.replay.gto) / [局面](../../tests/examples/preflop/hand-01-2p-facing-5bet-shove.spot.gto) | 2 / 2 | 翻前 / Cash | SB 开池、4-bet，面对 BB 5-bet 全下 | -0.582874 | -0.582874 | 0.0006725 → ≈0 | 0.130 |
| [02](../../tests/examples/preflop/hand-02-3p-short-stack-reshove.replay.gto) / [局面](../../tests/examples/preflop/hand-02-3p-short-stack-reshove.spot.gto) | 3 / 3 | 翻前 / MTT | BTN 开池，SB 3-bet，短码 BB 全下，BTN 再全下 | 1.288798 | 1.288798 | 0.0001274 → ≈0 | 0.050 |
| [03](../../tests/examples/preflop/hand-03-4p-straddle-squeeze.replay.gto) / [局面](../../tests/examples/preflop/hand-03-4p-straddle-squeeze.spot.gto) | 4 / 2 | 翻前 / Cash | UTG straddle，BTN 开池，SB 跟注，BB squeeze 后面对 BTN 全下 | -14.163089 | -14.163089 | 0.0004081 → ≈0 | 0.137 |
| [04](../../tests/examples/preflop/hand-04-6p-short-stack-jam.replay.gto) / [局面](../../tests/examples/preflop/hand-04-6p-short-stack-jam.spot.gto) | 6 / 3 | 翻前 / MTT | UTG 开池、一家冷跟，CO squeeze，短码 SB 全下，UTG 再全下 | 5.277882 | 5.277882 | 0.0002647 → ≈0 | 0.050 |
| [05](../../tests/examples/preflop/hand-05-8p-straddle-squeeze.replay.gto) / [局面](../../tests/examples/preflop/hand-05-8p-straddle-squeeze.spot.gto) | 8 / 3 | 翻前 / Cash | straddle 池 limp、加注、冷跟，BTN squeeze 后面对 SB 全下、BB 短码跟注 | -5.846113 | -5.846113 | 0.0004757 → ≈0 | 0.197 |
| [06](../../tests/examples/flop/hand-06-2p-flop-donk-bet.replay.gto) / [局面](../../tests/examples/flop/hand-06-2p-flop-donk-bet.spot.gto) | 2 / 2 | 翻牌 / Cash | 单加注底池，BB 在 7♥8♠2♣ donk，跟注分支保留转牌第二枪 | -0.461538 | -0.461538 | 0.0110723 → ≈0 | 0.024 |
| [07](../../tests/examples/flop/hand-07-3p-3bet-pot-short-call.replay.gto) / [局面](../../tests/examples/flop/hand-07-3p-3bet-pot-short-call.spot.gto) | 3 / 3 | 翻牌 / MTT | 3-bet 三人池，SB 过牌，BB 下注，短码 BTN 跟注 | 2.024942 | 2.024942 | 0.0017347 → ≈0 | 0.030 |
| [08](../../tests/examples/flop/hand-08-4p-cbet-facing-shove.replay.gto) / [局面](../../tests/examples/flop/hand-08-4p-cbet-facing-shove.spot.gto) | 4 / 2 | 翻牌 / Cash | SB 翻前 squeeze，J♣8♠5♥ 持续下注后面对全下 | -8.471482 | -8.471482 | 0.0309166 → ≈0 | 0.084 |
| [09](../../tests/examples/flop/hand-09-6p-limp-reraise-pot.replay.gto) / [局面](../../tests/examples/flop/hand-09-6p-limp-reraise-pot.spot.gto) | 6 / 3 | 翻牌 / MTT | limp-reraise 三人见翻牌，短码 BB donk，UTG 隔离加注 | 1.487718 | 1.487718 | 0.0139066 → ≈0 | 0.030 |
| [10](../../tests/examples/flop/hand-10-8p-straddle-pot-shove.replay.gto) / [局面](../../tests/examples/flop/hand-10-8p-straddle-pot-shove.spot.gto) | 8 / 2 | 翻牌 / Cash | straddle 池 BTN squeeze；翻牌一家过牌，中位下注，BTN 加至全下 | -6.783120 | -6.783120 | 0.0461516 → ≈0 | 0.090 |
| [11](../../tests/examples/turn/hand-11-2p-turn-donk-bet.replay.gto) / [局面](../../tests/examples/turn/hand-11-2p-turn-donk-bet.spot.gto) | 2 / 2 | 转牌 / Cash | 3-bet 池，翻牌过牌跟注，转牌 BB donk 16，SB 可弃、跟、加到 44 | 21.014247 | 21.014252 | 0.0016086 → 0.0016086 | 0.040 |
| [12](../../tests/examples/turn/hand-12-3p-turn-bet-and-raise.replay.gto) / [局面](../../tests/examples/turn/hand-12-3p-turn-bet-and-raise.spot.gto) | 3 / 3 | 转牌 / Cash | 翻前 limp 后加注，翻牌下注、加注、冷跟；三人打到转牌，河牌也可下注 | -4.362452 | -4.362452 | 0.0012638 → 0.0012638 | 0.072 |
| [13](../../tests/examples/turn/hand-13-4p-turn-donk-shove.replay.gto) / [局面](../../tests/examples/turn/hand-13-4p-turn-donk-shove.spot.gto) | 4 / 3 | 转牌 / MTT | 翻牌短码全下并遇加注，转牌四连张，BB donk 全下，三人争池 | -5.951598 | -5.951598 | 0.0000037 → ≈0 | 0.040 |
| [14](../../tests/examples/turn/hand-14-6p-monotone-flop-to-turn-shove.replay.gto) / [局面](../../tests/examples/turn/hand-14-6p-monotone-flop-to-turn-shove.spot.gto) | 6 / 2 | 转牌 / MTT | 翻前 squeeze，单色翻牌下注、加注、两家跟，转牌 BB donk 全下 | -6.743585 | -6.743585 | 0.0000033 → ≈0 | 0.040 |
| [15](../../tests/examples/turn/hand-15-8p-turn-check-raise-shove.replay.gto) / [局面](../../tests/examples/turn/hand-15-8p-turn-check-raise-shove.spot.gto) | 8 / 4 | 转牌 / Cash | 四人留池，双对转牌过牌、下注、跟注、过牌全下，有两家待回应 | 6.271492 | 6.271485 | 0.000343 → 0.000343 | 0.040 |
| [16](../../tests/examples/river/hand-16-2p-river-bluff.replay.gto) / [局面](../../tests/examples/river/hand-16-2p-river-bluff.spot.gto) | 2 / 2 | 河牌 / Cash | 翻牌过牌跟注、转牌双方过牌，A 高干燥河牌可用无摊牌价值的牌诈唬 | 2.854963 | 2.855044 | 0.0000439 → 0.0000439 | 0.040 |
| [17](../../tests/examples/river/hand-17-3p-river-reraise.replay.gto) / [局面](../../tests/examples/river/hand-17-3p-river-reraise.spot.gto) | 3 / 2 | 河牌 / Cash | 翻前 3-bet，K 高对子翻牌及转牌均过牌，河牌可反加全下 | 4.410980 | 4.410630 | 0.0017396 → 0.0017396 | 0.048 |
| [18](../../tests/examples/river/hand-18-4p-three-heart-river.replay.gto) / [局面](../../tests/examples/river/hand-18-4p-three-heart-river.spot.gto) | 4 / 2 | 河牌 / Cash | 翻前 limp 后弃牌留下死钱，翻牌过牌跟注，三红桃转牌均过牌 | 7.678689 | 7.679463 | 0.0014941 → 0.0014941 | 0.040 |
| [19](../../tests/examples/river/hand-19-6p-straight-texture-river.replay.gto) / [局面](../../tests/examples/river/hand-19-6p-straight-texture-river.spot.gto) | 6 / 2 | 河牌 / Cash | straddle 加注池，翻牌转牌均过牌，四连张河牌可半池下注或反加全下 | -0.299337 | -0.300120 | 0.0013183 → 0.0013183 | 0.056 |
| [20](../../tests/examples/river/hand-20-8p-double-paired-river.replay.gto) / [局面](../../tests/examples/river/hand-20-8p-double-paired-river.spot.gto) | 8 / 2 | 河牌 / Cash | 翻前两名跟入者弃牌，翻牌过牌跟注，转牌 donk 被跟，双对面进河牌 | 3.158718 | 3.159123 | 0.0018468 → 0.0018468 | 0.072 |

## 参考解及验收口径

- **第 1–10、13–14 局**。到目标节点后仅一名玩家有自由决策。独立枚举兼容底牌、公共牌、主池和边池，按每手底牌计算弃牌与跟注等动作的 EV；MTT 将终局筹码换算成奖金权益。第 1 局在标准牌堆上穷举 10,273,824 个“联合底牌、公共牌面”组合。第 2–5 局给出 12 张候选公共牌，第 6 局给出 7 张候选牌并固定下一街第二枪；第 7–10 局在完整剩余牌堆上发完后续两街，后续街只过牌。第 13–14 局枚举完整剩余河牌。
- **第 11 局**。双方在转牌和河牌可继续博弈。以独立零和线性规划给出同树均衡价值，枚举指定的 7 张候选河牌。Q♥8♥3♣2♦ 上 J♥T♥ 面对 16 筹码 donk，求解器跟注 63.55%、半诈唬加到 44 的频率为 36.45%。
- **第 12 局**。三家都有两个带权私牌组合，转牌可下注 12、加到 30，河牌可下注 16。三名玩家分别有 430、430、362 个含多个合法动作的信息集。独立程序在 3 张候选河牌上重建博弈，算出返回策略的逐座收益，分别搜索每位玩家全部合法单方偏离。表中参考 EV 是独立回算的策略价值，均衡质量由独立 NashConv 验收。
- **第 15 局**。八人开局，四人在池，两家已经全下，另两家的决策影响所有边池。独立枚举双方策略支持集，验证得到的一组均衡及所有单方偏离。表中给出该组均衡的 EV 供查看。验收求解器策略时核对逐座策略价值和最大可获偏离收益，允许多个均衡具有不同的逐座收益。
- **第 16–20 局**。运行开源 TexasSolver，同一河牌、范围、权重、底池、有效筹码及逐节点下注菜单下求解 10,001 轮 DCFR；本项目运行 1,500 轮 CFR+。每局有 264–328 种兼容底牌分配。在统一死钱和 EV 原点后，由 TexasSolver 双方最佳响应给出均衡价值区间；表中参考 EV 取区间中点。用独立七选五牌力及最佳响应程序回算两套策略。五局新版 EV 到中点的最大距离为 0.000784 筹码。参考策略、参考区间、源版本和重算方法见 [TexasSolver 对拍说明](../../tests/external_river/README.md)。

所有范围都以到达目标节点为条件。第 2–6、11–12 局限制候选公共牌。五局外部引擎均为两名玩家打到河牌，较早弃牌玩家的投入计入底池。八人整桌宽范围、从翻前开始四条街自由下注的策略仍待外部验证。

## 实际发现

**固定 64 轮容易掩盖复杂多人局面的误差。** 第 12 局新版在 64 轮的 NashConv 是 0.835066 筹码，超过 0.072 的门限；4,000 轮降到 0.001264。第 20 局在 64 轮为 0.488055，1,500 轮为 0.001847，上限为 0.072。逐局表使用相同的版本间预算：1–5 局各 256 轮，6–10 局各 32 轮，11、13–15 局各 2,048 轮，第 12 局 4,000 轮，第 16–20 局各 1,500 轮。在这些预算下旧版也能通过 20 局；新版在 12 个单步决策局面把剩余偏离收益降到浮点误差。

**奖金模型会翻转决定。** 第 2 局相同的 A♦Q♣ 跟注相对弃牌增加 6.435390 筹码，却损失 2.217228 美元奖金权益。同一手牌在该 MTT 应弃牌。两项增量使用相同范围、发牌和边池规则，分别以筹码和奖金结算。

**下注频率偏差要用行动 EV 追查。** 第 16 局河牌 6♣5♣ 摊牌权益为零，在 20 筹码底池下注 10，对手弃牌率约 35.66%，高于盈亏平衡的三分之一。新版下注 99.9994%，TexasSolver 下注 100%。第 18 局三红桃面上的 5♠3♠ 是一对五，两套引擎对该手下注半池的频率最多观察到 28.03 个百分点差异。固定 TexasSolver 的对手和后续行动，只将该手根节点换为本项目 6,000 轮策略，条件 EV 减少 0.000196 筹码。详细的三个预算、各动作 EV 及原始数值见 [第 18 局逐手诊断](../../tests/external_river/README.md)。

## 复现

从项目根目录构建，完整对拍需 Python、NumPy 和 SciPy。CTest 会按每局独立登记的误差限判定。加上 `-V` 可查看对应测试输出的 JSON（含目标座位、范围、收益和动作）。单局牌谱和求解输入也可分别交给 CLI。

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel 4
(cd build && ctest -C Release -L original20 --output-on-failure -j 4)
(cd build && ctest -C Release -R '^original[.]12[.]' -V)
./build/river-gto replay tests/examples/river/hand-18-4p-three-heart-river.replay.gto
./build/river-gto compact tests/examples/river/hand-18-4p-three-heart-river.spot.gto --iterations 6000
python tests/external_river/diagnose18.py ./build/river-gto
```

全量 CTest 还会从生成器重新生成 42 份文本，并与发布文件逐一核对。额外公开网页校准的来源见 [公开局面](../../tests/PUBLIC_CASES.md)。
