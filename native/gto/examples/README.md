# RiverBench 原生求解器样例

`*.spot.gto` 是可直接求解的决策快照，`*.replay.gto` 记录到达该快照的行动。单文件样例的用法见 [CLI 说明](../README.md)。

| 目录 | 内容 |
|---|---|
| [basics/](basics/README.md) | 基础样例，涵盖发牌与结算规则、多人局面和策略 |
| [replays/](replays/) | 成对的回放与决策快照，涵盖[固定底牌行动线](replays/action-lines/README.md)、[加权范围行动线](replays/range-lines/README.md)和[加权翻前 3-bet](replays/preflop-equity/README.md) |
| [benchmarks/](benchmarks/) | 带独立参考的求解对拍，涵盖[原创牌局](benchmarks/original20/README.md)、[公开题库](benchmarks/public/README.md)、[外部翻后对拍](benchmarks/external-postflop/README.md)、[翻前枚举](benchmarks/complex-preflop/six-max-squeeze.gto)和[边池跟注门槛](benchmarks/side-pot-threshold/README.md) |

带独立数学预期的样例可查阅 [题册](../math-oracles/README.md)。
