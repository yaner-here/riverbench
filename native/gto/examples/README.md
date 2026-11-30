# RiverBench 原生求解器样例

`*.spot.gto` 是可直接求解的决策快照，`*.replay.gto` 记录到达该快照的行动。单文件样例的用法见 [CLI 说明](../README.md)。

| 目录 | 内容 |
|---|---|
| [basics/](basics/README.md) | 18 个基础样例，按发牌与结算规则、多人局面、策略分组 |
| [action-lines/](action-lines/README.md) | 84 条固定底牌行动线，按 2 至 8 人桌分组 |
| [range-lines/](range-lines/README.md) | 七条跨街加权范围行动线 |
| [preflop-equity/](preflop-equity/README.md) | 七个带未知公共牌的加权翻前 3-bet 局面 |
| [complex-preflop/](complex-preflop/six-max-squeeze.gto) | 六人翻前 squeeze，覆盖完整牌堆的独立枚举 |
| [side-pot-threshold/](side-pot-threshold/README.md) | 八人河牌边池的弃牌、无差异、跟注门槛 |
| [original20/](original20/README.md) | 21 个原创对拍牌局，按决策街分组 |
| [public/](public/README.md) | Kuhn 扑克及公开求解器教程中的参考局面 |
| [external-postflop/](external-postflop/README.md) | 三个翻后局面与外部求解器对拍 |

带独立数学预期的样例可查阅 [题册](../math-oracles/README.md)。
