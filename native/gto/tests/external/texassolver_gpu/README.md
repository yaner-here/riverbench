# TexasSolver GPU 翻前范围

[`btn-bb-100bb.json`](btn-bb-100bb.json) 保存 6 人桌 100BB 的三条 BTN 对 BB 行动线，包含双方按 169 类手牌索引的非零权重、上游文件路径和 SHA-256。数据来自固定提交下的 [Quick Start 目录](https://github.com/bupticybee/TexasSolverGPU/blob/02b4e03f7f3ef1dbdefc2884e82ffcaa5b99033d/quick_start/6max.jsonl)及其中指向的 `ranges/` 文件。

| 翻前行动线 | 翻牌底池 | 翻牌有效筹码 |
|---|---:|---:|
| BTN 开到 2.5BB，BB 跟注 | 5.5BB | 97.5BB |
| BTN 开到 2.5BB，BB 加到 11BB，BTN 跟注 | 22.5BB | 89BB |
| BTN 开到 2.5BB，BB 加到 11BB，BTN 加到 24BB，BB 跟注 | 48.5BB | 76BB |

CTest 回放翻前行动，核对翻牌底池、有效筹码、行动座位和完整带权组合。随后在测试指定的牌面上过牌到摊牌，独立枚举合法私牌组合并复算带权 EV。EV、最佳响应 EV 和 NashConv 的容差均为 `1e-7` 筹码，测试中 2 筹码等于 1BB。上游文件提供的是走完该行动线后各手牌的范围权重。

构建后在构建目录运行 `ctest -L reference_range --output-on-failure`。
