# 外部求解器标准答案

每局一个 `*.json.gz`，解压后为 UTF-8 JSON。用 `ctest -L reference_external --output-on-failure` 离线检验。

| 文件 | 来源 | 导出方式 | 决策街 |
|---|---|---|---|
| `hand-16.json.gz` 至 `hand-20.json.gz` | [TexasSolver](../texassolver/README.md) | 按仓库输入重算 10,001 轮并导出 | 河牌 |
| `connected-flop.json.gz`、`two-tone-turn.json.gz` | [b-inary/postflop-solver](../postflop/README.md) | 按仓库输入重算 6,000 轮并导出 | 翻牌、转牌 |
| `bluff-river.json.gz`、`donk-turn.json.gz` | [b-inary/postflop-solver](../postflop/README.md) | 按仓库输入重算 6,000 轮并导出 | 河牌、转牌 |
| `asymmetric-river.json.gz` | [ucsandman/postflop](../postflop/README.md) | 从上游公开结果直接导入，原结果跑了 2,000 轮 | 河牌 |

十局都是求解节点两人在池的无抽水现金桌。标准答案是相同牌面、范围和下注树下的数值参考解。

| JSON 字段 | 内容 |
|---|---|
| `input` | 仓库中的 `*.spot.gto` 路径和 SHA-256，换行统一为 LF 后计算 |
| `source` | 求解器、上游提交、来源链接、导出方式、迭代次数及可用的上游输入或输出哈希 |
| `reported` | 外部引擎报告的收益指标，双方按 OOP、IP 排列。TexasSolver 的最佳响应 EV 以外部引擎的零和原点计 |
| `answer` | 以筹码计的各座策略 EV、最佳响应 EV、NashConv 与 OOP 的均衡 EV 区间。各座 EV 由导出的策略独立复算并对齐到输入牌局的筹码口径 |
| `strategy` | 每条记录对应一个决策座位、行动历史和两张底牌，附该手牌在该节点的全部动作概率 |

`history` 使用 RiverBench CLI 的行动线格式，根节点为空字符串。座位从 0 开始，以局面输入的座位为准。测试根据均衡 EV 区间与 NashConv 阈值判定，允许 EV 等价的策略有不同的动作频率。

例如，在项目根目录查看第 19 局的来源、收益和前五条策略：

```sh
gzip -dc tests/external/answers/hand-19.json.gz | jq '{source, answer, strategy: .strategy[:5]}'
```
