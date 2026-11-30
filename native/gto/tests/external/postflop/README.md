# 外部 GTO 翻后对拍

这些局面在 CTest 中有独立编号。原有 21 局及其 63 组算法对拍沿用原编号。

| 用例与输入 | 下注树 | 外部参考来源 |
|---|---|---|
| [连张翻牌](../../examples/flop/connected-flop.spot.gto) · T♦9♦6♥ | 翻牌和转牌可下注全下，双方一路过牌时，河牌可下 10 或全下。覆盖 19,800 组合法私牌和有序公共牌组合、45,742 个信息集 | 采用 b-inary/postflop-solver 公开示例的翻牌，自定较窄带权范围和下注树后，由该引擎重新求解 |
| [双色转牌](../../examples/turn/two-tone-turn.spot.gto) · Q♠J♥2♥8♣ | 转牌可下 8 或 16，河牌可下 10 或 22，两街都允许面对下注反加全下。覆盖 1,892 组合法私牌和河牌组合、16,170 个信息集 | 采用 ucsandman/postflop 公开转牌样例的牌面，自定较窄带权范围和下注树后，由 b-inary/postflop-solver 重新求解 |
| [非对称河牌](../../examples/river/asymmetric-river.spot.gto) · K♠7♦2♣8♥3♦ | 双方均可下 10，只有 IP 面对 OOP 下注可加至全下 20。覆盖 132 组合法私牌、57 个信息集 | 从 ucsandman/postflop 的公开导出直接提取完整逐手策略及收益。复现其范围、底池、筹码和合法动作树 |
| [河牌 bluff](../../examples/river/bluff-river.spot.gto) · A♠K♥9♦4♣2♠ | 转牌过牌过牌。河牌 BB 选择过牌或下满池，BTN 面对下注选择弃牌或跟注 | b-inary/postflop-solver |
| [转牌 donk](../../examples/turn/donk-turn.spot.gto) · A♠K♥9♦4♣ | BB 在翻牌过牌跟注，转牌可领先下满池。BB 过牌时，BTN 也可下注 10 筹码 | b-inary/postflop-solver |

跨街用例以完整 52 张牌为发牌池，根据公共牌和私牌移除冲突。这些模型都是无抽水、两人在池的现金桌局面。bluff 和 donk 用例走完回放后，三种算法都对照外部导出逐项核对领先下注节点及对手的回应，容差为 1 个百分点，并对全树独立验证 EV 和 NashConv。

## 离线运行与刷新参考

构建后在构建目录运行 `ctest -L external_postflop -j 3 --output-on-failure`。导出结果保存在[标准答案目录](../answers/README.md)。常规测试只需要 RiverBench 和 Python 标准库。

河牌导入固定公开文件，导入脚本核对原文件 SHA-256。以下命令从 RiverBench 根目录运行。

```sh
curl -fL https://raw.githubusercontent.com/ucsandman/postflop/5fc7ee3d92b823b6c58e4f58cbee7d50d5e9e6de/fixture-river.json -o fixture-river.json
python3 tests/external/postflop/import_reference.py asymmetric-river fixture-river.json
```

跨街参考由 b-inary/postflop-solver 提交 `9d1509fe5077d019825f833eed04b16d342dfda1` 的未压缩、单线程求解生成，各运行 6,000 轮。该引擎的双人 exploitability 为 NashConv 的一半，导出时做了换算。将本库 `tests/external/postflop/refresh.rs` 复制到对应外部源码的 `examples/riverbench.rs`。在外部目录运行 `cargo build --release --no-default-features --example riverbench`，回到 RiverBench 根目录运行：

```sh
python3 tests/external/postflop/import_reference.py connected-flop /path/to/postflop-solver/target/release/examples/riverbench
python3 tests/external/postflop/import_reference.py two-tone-turn /path/to/postflop-solver/target/release/examples/riverbench
python3 tests/external/postflop/import_reference.py bluff-river /path/to/postflop-solver/target/release/examples/riverbench
python3 tests/external/postflop/import_reference.py donk-turn /path/to/postflop-solver/target/release/examples/riverbench
```

[公开翻牌示例源码](https://github.com/b-inary/postflop-solver/blob/9d1509fe5077d019825f833eed04b16d342dfda1/examples/basic.rs) · [公开转牌输入和策略](https://github.com/ucsandman/postflop/blob/5fc7ee3d92b823b6c58e4f58cbee7d50d5e9e6de/fixture-turn.json) · [公开河牌原始策略](https://github.com/ucsandman/postflop/blob/5fc7ee3d92b823b6c58e4f58cbee7d50d5e9e6de/fixture-river.json)
