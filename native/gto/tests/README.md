# RiverBench 测试分类

用 CTest 按标签筛选。例如在构建目录执行 `ctest -L reference_external -j 3 --output-on-failure`，或用 `ctest -N -L algorithm_matrix` 列出原创牌局的 63 项算法对拍。标签可以重叠。比如第 18 局属于 `algorithm_matrix`、`river` 和 `reference_external`。

## 目录结构

| 目录 | 内容 |
|---|---|
| `native/` | C++ API、牌力、结算、WASM ABI 测试及原生验证程序 |
| `cli/` | 通过 CLI 运行的规则、回放、公开基准和回归测试 |
| `external/answers/` | 十份外部求解器[标准答案](external/answers/README.md)，每局一个压缩 JSON |
| `external/texassolver/` | 第 16–20 局的外部导出、验收和独立求值 |
| `external/texassolver_gpu/` | TexasSolver GPU 公开翻前范围和按动作拆分的牌表 |
| `external/postflop/` | 外部翻后局面的导入和验收 |
| `scenarios/` | 21 局算法对拍使用的场景代码、CFR 逐轮核验及输入导出 |
| `replay-fixtures/` | 牌谱清单和生成器 |
| `examples/` | 按决策街归档的 `*.spot.gto` 和 `*.replay.gto` |

`tests/CMakeLists.txt` 注册全部测试。原生测试程序由 CMake 输出到构建目录。

## 21 个原创局面

每个局面对普通 CFR、CFR+、DCFR 各注册一项测试。名称中的桌型表示牌谱开局人数。求解节点仍在争池的人数，以及拥有自由决策的人数，需要结合该局的牌谱和下注树读取。

| 主要参考依据 | 编号 | 局数 | 验收内容 | CTest 标签 |
|---|---|---:|---|---|
| 独立穷举动作收益 | 1–10、13–14 | 12 | 枚举合法私牌、公共牌及结算，比较动作 EV。前十局还有逐手策略频率检查 | `reference_math` |
| 独立双人零和线性规划 | 11 | 1 | 比较同一行动树的均衡 EV，并复算最佳响应 | `reference_math` |
| 独立验证一组均衡 | 15 | 1 | 在四人在池且两人已全下的局面，核验一组参考均衡和求解策略的单方偏离 | `reference_math` |
| 独立最佳响应 | 12、21 | 2 | 复算各座 EV、最佳响应及 NashConv，按原局门槛验收 | `reference_best_response` |
| TexasSolver 同树数值解 | 16–20 | 5 | 对齐 EV 原点和下注树，比较 OOP EV，独立复算 NashConv | `reference_external` |

| 求解街 | 编号 | 局数 | 示例 |
|---|---|---:|---|
| 翻前 | 1–5 | 5 | 翻前跟注或弃牌，含多人、短筹码全下和 ICM |
| 翻牌 | 6–10 | 5 | 冷跟、squeeze 或 straddle 带来的决策，部分局面有下注反制 |
| 转牌 | 11–15、21 | 6 | donk、边池、多人 limp 底池及跨街决策 |
| 河牌 | 16–20 | 5 | 双人河牌诈唬、多个下注尺寸和加注全下 |

现金桌为 **15 局**，ICM 锦标赛为 **6 局**（2、4、7、9、13、14）。各街的 `hand-*.spot.gto` 和 `hand-*.replay.gto` 位于 [测试牌局目录](examples/)。TexasSolver 的参考策略和版本见 [河牌对拍](external/texassolver/README.md)。

## 其他测试组

| 类别 | CTest 标签或名称 | 范围 |
|---|---|---|
| 独立求解器对拍 | `external_postflop`、`reference_external` | 覆盖整副牌发牌的翻牌和转牌、公开河牌策略、河牌 bluff 和转牌 donk。见 [输入和复现方法](external/postflop/README.md) |
| 外部翻前范围 | `reference_range` | [TexasSolver GPU 公开数据](external/texassolver_gpu/README.md)的行动线回放、范围和结算 |
| 外部翻前表全量回归 | `texassolver_gpu_preflop` | 743 条范围路径、852 个公开决策节点 |
| 外部翻前动作表导入 | `preflop_policy_import` | 按动作导入全部 169 类牌，核对可用的动作比例及范围权重 |
| 翻前逐手动作概率 | `reference_preflop_policy`、`preflop_grid169` | [BB 面对 BTN 开池](../math-oracles/README.md)，包括单一组合的混合策略和完整 13×13 矩阵 |
| 复杂行动线策略 | `complex_policy` | 河牌 bluff、转牌 donk、UTG straddle 防守及 BB 5-bet。每局回放到决策节点，三种算法逐项比较动作概率 |
| 公开题目与文章 | `reference_published` | GTO Wizard 玩具题、GTO Mentor 河牌、Kuhn 论文和其他公开河牌用例 |
| 规则、牌力、结算 | `rules`、`coverage` | 合法动作、花色、摊牌、主池和边池、抽水、完整底牌组合覆盖 |
| 行动线与数据一致性 | `replay` | 从盲注回放牌谱、验证求解快照与生成输入 |
| 求解与数值 | `accuracy`、`reference_math` | 独立数学答案、均衡证书、线性规划、反例和收敛门槛 |
| 接口 | `interface` | CLI、WASM ABI |

新增对拍使用仓库内冻结的策略，常规 CTest 离线运行。需要刷新外部参考时，才需要运行外部引擎或下载公开输入。


公开基准来源为 [GTO Wizard 玩具题](https://blog.gtowizard.com/how-to-solve-toy-games/)、[GTO Mentor 河牌](https://www.gtomentor.com/insights/river-strategy-poker-guide)、[双人 Kuhn 扑克](https://poker.cs.ualberta.ca/publications/hoehn.msc.pdf)和[三人 Kuhn 扑克](https://www.ifaamas.org/Proceedings/aamas2013/docs/p247.pdf)。
