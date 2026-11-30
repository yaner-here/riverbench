# 外部 GTO 翻后对拍

这三局作为独立测试组加入 CTest。原有 21 局及其 63 组算法对拍沿用原编号。

| 用例与输入 | 下注树 | 外部参考来源 |
|---|---|---|
| [连张翻牌](../examples/flop/connected-flop.spot.gto) · T♦9♦6♥ | 翻牌和转牌可下注全下，双方一路过牌时，河牌可下 10 或全下。覆盖 19,800 组合法私牌和有序公共牌组合、45,742 个信息集 | 采用 b-inary/postflop-solver 公开示例的翻牌，自定较窄带权范围和下注树后，由该引擎重新求解 |
| [双色转牌](../examples/turn/two-tone-turn.spot.gto) · Q♠J♥2♥8♣ | 转牌可下 8 或 16，河牌可下 10 或 22，两街都允许面对下注反加全下。覆盖 1,892 组合法私牌和河牌组合、16,170 个信息集 | 采用 ucsandman/postflop 公开转牌样例的牌面，自定较窄带权范围和下注树后，由 b-inary/postflop-solver 重新求解 |
| [非对称河牌](../examples/river/asymmetric-river.spot.gto) · K♠7♦2♣8♥3♦ | 双方均可下 10，只有 IP 面对 OOP 下注可加至全下 20。覆盖 132 组合法私牌、57 个信息集 | 从 ucsandman/postflop 的公开导出直接提取完整逐手策略及收益。复现其范围、底池、筹码和合法动作树 |

两局跨街用例均以完整 52 张牌为发牌池，根据公共牌和私牌移除冲突。外部引擎与 RiverBench 都按实际合法发牌计算。这三个模型是无抽水、两人在池的现金桌局面。

## 实测与验收

金额单位为筹码。外部和 RiverBench 的 OOP EV 都扣除此前已投入的半个起始底池。表中的外部 NashConv 由独立序列求值器复算。RiverBench 使用 CFR+，最多 600 轮（河牌 2,000 轮），此表记录达到精度目标时的实测轮次。耗时为该次 Release 单线程求解的墙钟时间，随并行负载波动。

| 用例 | 外部 OOP EV | RiverBench OOP EV | 外部 NashConv | RiverBench NashConv / 上限 | 实际轮数 | 求解墙钟 |
|---|---:|---:|---:|---:|---:|---:|
| 连张翻牌 | 2.010296 | 2.005548 | < 1e−10 | 0.039182 / 0.040 | 80 | 13.91 秒 |
| 双色转牌 | −1.840990 | −1.846376 | 0.000170 | 0.042503 / 0.044 | 310 | 48.18 秒 |
| 非对称河牌 | −0.909091 | −0.907586 | 0.000683 | 0.015283 / 0.020 | 160 | 0.03 秒 |

独立检查覆盖以下各项：

- 由牌局输入重建全部合法信息集和行动菜单，核对保存的外部策略及 RiverBench 输出是否覆盖它们。
- 固定另一个座位的策略，对未知私牌先加权，再在各信息集选最佳响应。由外部两席的最佳响应得到 OOP 均衡 EV 区间 `[-BR(IP), BR(OOP)]`。
- RiverBench 的独立 OOP EV 与外部区间中点相差最多起始底池的 0.1%。RiverBench 的独立 NashConv 上限为起始底池的 0.2%。用例另外核验原生报告的策略 EV、最佳响应和 NashConv，容差为 1e−8 筹码。

## 离线运行与刷新参考

构建后在构建目录运行 `ctest -L external_postflop -j 3 --output-on-failure`。策略以压缩 JSON 保存在 `tests/external_postflop/`，含输入 SHA-256、外部版本、轮数、原报告 EV 和 NashConv 以及完整逐手概率。常规测试只需要 RiverBench 和 Python 标准库。

河牌导入固定公开文件，导入脚本核对原文件 SHA-256。以下命令从 RiverBench 根目录运行。

```sh
curl -fL https://raw.githubusercontent.com/ucsandman/postflop/5fc7ee3d92b823b6c58e4f58cbee7d50d5e9e6de/fixture-river.json -o fixture-river.json
python3 tests/external_postflop/import_reference.py asymmetric-river fixture-river.json
```

跨街参考由 b-inary/postflop-solver 提交 `9d1509fe5077d019825f833eed04b16d342dfda1` 的未压缩、单线程求解生成，各运行 6,000 轮。该引擎的双人 exploitability 为 NashConv 的一半，导出时做了换算。将本库 `tests/external_postflop/refresh.rs` 复制到对应外部源码的 `examples/riverbench.rs`。在外部目录运行 `cargo build --release --no-default-features --example riverbench`，回到 RiverBench 根目录运行：

```sh
python3 tests/external_postflop/import_reference.py connected-flop /path/to/postflop-solver/target/release/examples/riverbench
python3 tests/external_postflop/import_reference.py two-tone-turn /path/to/postflop-solver/target/release/examples/riverbench
```

[公开翻牌示例源码](https://github.com/b-inary/postflop-solver/blob/9d1509fe5077d019825f833eed04b16d342dfda1/examples/basic.rs) · [公开转牌输入和策略](https://github.com/ucsandman/postflop/blob/5fc7ee3d92b823b6c58e4f58cbee7d50d5e9e6de/fixture-turn.json) · [公开河牌原始策略](https://github.com/ucsandman/postflop/blob/5fc7ee3d92b823b6c58e4f58cbee7d50d5e9e6de/fixture-river.json)
