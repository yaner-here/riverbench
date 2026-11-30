# 独立 TexasSolver 河牌对拍（16–20）

从 **2、3、4、6、8 人 NLHE 现金桌**的强制盲注起点回放到河牌。五条记录都恰有两名存活玩家，均用无抽水筹码 EV。CLI 回放提供实际座位、公共牌、底池、剩余筹码和历史投入。两侧从同一份回放快照读取河牌参数。弃牌玩家的手牌保持未知，河牌双方的带权范围是给定的节点条件。每家从二十二个带权具体花色组合开始，按该局公共牌删除冲突组合，再按双方权重乘积和对手阻断归一化。每局的牌面、筹码、双方范围、权重与合法下注尺度都在 `bench.py` 的 `CASES`、`RANGES` 和 `case()` 中。第 16 局允许双方下注半池，17–20 局还允许面对开注全下反加，第 18–20 局有两个开注尺度。

**参考值来自实际运行的外部引擎。** 使用 [TexasSolver console 源码快照](https://github.com/bupticybee/TexasSolver/tree/02c8021ee1307c18aa1e76b772c6ae1451601bc6)。下载包 SHA-256 为 `776c67213c4fbabf12a30073ce687801ab7abcaf3a5941e7e29130e85cd3cac2`。未修改该版本源码，使用其牌力词典、完整决策树、单线程 DCFR、关闭花色同构，运行 10,001 轮。RiverBench 使用同一树的 Compact CFR+，运行 1,500 轮。各公共决策历史的动作菜单都做全量比较。

TexasSolver 报告双方对平均策略取最佳响应的筹码 EV，0 为 IP，1 为 OOP。零和博弈中 OOP 均衡 EV 的数值界是 `[-BR(IP), BR(OOP)]`。记录两端及中点，输出中 `expected_ev` 使用中点。二者相差即参考策略 NashConv，原程序内部使用单精度运算。RiverBench 使用开局座位编号，计算整手牌以来的净 EV。TexasSolver 的两名玩家各按起始底池的一半计入前期投入。外部参考转为整桌 OOP 净 EV 时，加上“河牌起始底池的一半 − OOP 到河牌为止的总投入”。五例修正额分别为 0、0、1、2、2 筹码。另校验每名已弃牌玩家的完整 EV 等于其已投入筹码的相反数，且整桌 EV 总和为零。

| 轮次 | 起始牌桌 / 河牌人数 | 板面 | OOP/IP 组合 | 合法联合组合 | 外部 EV 中点 | RiverBench EV | RiverBench NashConv | 根动作最大差（百分点） |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| 16 | 2/2 | As 7d 2c 4h 9s | 20/18 | 326 | 2.854963 | 2.855044 | 0.000044 | 0.0074 |
| 17 | 3/2 | Kh Kd 6c 8d 2s | 18/17 | 275 | 4.410981 | 4.410630 | 0.001740 | 0.1202 |
| 18 | 4/2 | Ah 8h 2d Jh 5c | 18/16 | 264 | 7.678689 | 7.679463 | 0.001494 | 0.5999 |
| 19 | 6/2 | 8d 9s Tc Jh 3c | 21/16 | 302 | −0.299337 | −0.300120 | 0.001318 | 0.2016 |
| 20 | 8/2 | Qc Qs 7d 7h 4c | 20/18 | 328 | 3.158718 | 3.159123 | 0.001847 | 0.0644 |

`policy_audit.py` 还会独立读取两台求解器的逐手牌行为策略。Python 逐一枚举兼容的私牌组合，从七张中选五张比较牌力，沿整棵树结算筹码。独立计算 BR 时，只固定响应方自己的底牌，在每个信息集上先对未知对手底牌求加权和，再选择最佳行动。五个案例的审计均核对两名玩家的值和 NashConv，RiverBench 的 BR 允许 1e-8 筹码的浮点差，TexasSolver 日志采用单精度，容差 2e-5 筹码。JSON 中 `audited_reference_ev` 是外部导出策略的实际 OOP 净 EV，`expected_ev` 是外部双边 BR 区间的中点。

第 16 轮可用来检查纯诈唬的方向。大盲位拿 6♣5♣，在 A♠7♦2♣4♥9♠ 的河牌先行动，底池 20 筹码。对整个对手范围的摊牌权益为零，对实际平跟范围也为零；给定这组阻断牌后，对手面对 10 筹码下注以 64.3422% 平跟，其余弃牌。下注相对放弃摊牌的筹码收益约为 20×(1−0.643422)−10×0.643422=0.6973。RiverBench 的下注率为 99.9994%，TexasSolver 为 100%。第 19 轮则有混合诈唬：在 8♦9♠T♣J♥3♣ 上，先行动者持 5♠3♠，向 28 筹码底池下注 14 的频率分别为 60.52% 与 61.25%，该手遇平跟的权益接近零。第 18 轮的 5♠3♠ 在满池下注上的两边频率相差约 27.18 个百分点，显示同一局面的整体价值和单手频率应分开报告。

每轮的根动作频率按联合底牌概率加权。EV 容差设为初始底池的 0.1%，NashConv 上限设为 0.2%。根动作频率保留为诊断数据，同一 EV 允许多个均衡混合策略。

## 复验

项目根目录运行 `python tests/external_river/bench.py build/river-gto --json`。加 `--case 16` 可指定一轮。该步骤只需 Python 标准库及本地 CLI。`references.json` 收录参考策略根动作、全部行动菜单、生成外部输入的哈希及价值界。每轮 JSON 包含逐街动作、整桌人数、存活座位号、死钱及 EV 原点修正。程序的 `replay()` 先回放牌谱，`upstream_input()` 和 `native_input()` 从同一快照生成两个引擎所用的配置文本。第 17 轮翻前有 3-bet；第 19 轮有 4 筹码的 live straddle、小盲补齐后弃牌；第 20 轮两名 limp 玩家弃牌，随后翻牌下注、转牌转由另一家领先下注。

外部可执行程序与牌力词典由上游提供。以下是本轮在 Linux 采用的编译方式（GCC 14.2，无需 Qt 或 Rust）。从上述提交解压后，在上游源码根目录执行：

```bash
mkdir -p build-reference/objects
sources=(src/*.cpp src/{compairer,nodes,ranges,runtime,solver,tools,trainable}/*.cpp ext/fmt/src/format.cc)
for source in "${sources[@]}"; do
    g++ -O2 -std=c++17 -DNDEBUG -fopenmp -Iinclude -Iext/fmt/include -c "$source" \
        -o "build-reference/objects/$(basename "$source").o" || exit 1
done
ar rcs build-reference/libtexas.a build-reference/objects/*.o
g++ -fopenmp build-reference/objects/console.cpp.o build-reference/libtexas.a -o build-reference/console_solver
```

回到 RiverBench 根目录后，可重算五个参考并复跑被测引擎：

```bash
python tests/external_river/bench.py build/river-gto --json \
    --refresh /path/to/TexasSolver/build-reference/console_solver \
    --resources /path/to/TexasSolver/resources
```

## 第 18 轮的 5♠3♠

4 人开局，最终由 SB 对 BB。河牌 A♥8♥2♦J♥5♣，底池 20，SB 持 5♠3♠ 先动。独立回算从盲注起计的净筹码，强制执行选定的根动作后，两家在后续节点继续使用各自导出的策略。此底牌的根到达概率为 2.5494%。

| 引擎 / 轮数 | 过牌 | 下 10 | 下 20 | 过牌 EV | 下 10 EV | 下 20 EV | 当前混合相对最佳根动作损失 |
|---|---:|---:|---:|---:|---:|---:|---:|
| TexasSolver DCFR 10,001 | 0% | 18.230% | 81.770% | −2.830070 | 0.113901 | 0.114600 | 0.000128 |
| RiverBench CFR+ 64 | 0.08959% | 45.358% | 54.552% | −2.981753 | −0.022632 | 0.097482 | 0.057240 |
| RiverBench CFR+ 1,500 | 0.00017% | 45.414% | 54.586% | −3.089424 | 0.118189 | 0.116570 | 0.000889 |
| RiverBench CFR+ 6,000 | 0.00001% | 46.255% | 53.745% | −3.089341 | 0.118601 | 0.118474 | 0.000068 |

64 轮时，下注尺度之间仍有 0.120114 筹码的条件 EV 差异。提高到 6,000 轮后，满池下注频率仍与 TexasSolver 相差 28.03 个百分点，而两种下注在 RiverBench 对手与后续策略下的 EV 差已缩至 0.000126 筹码。再固定整个 TexasSolver 策略，仅将 SB 这一手牌在根节点的混合替换为 RiverBench 6,000 轮策略，条件 EV 减少 0.000196 筹码。这些结果表明此处两个下注尺度的回报非常接近，有限精度实验不能证明精确均衡的唯一性或多解性。

用 `python tests/external_river/diagnose18.py build/river-gto` 重新运行，完整数值在 `case18-diagnostic.json`。
