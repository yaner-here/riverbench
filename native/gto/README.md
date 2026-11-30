# RiverBench · C++17 GTO Solver

从一份有限牌局模型（座位、底牌范围、公共牌、可发牌、下注尺寸及收益规则）出发，计算各信息集上每个动作的平均概率。输出按座位给出策略 EV、单方最佳响应 EV 和 NashConv。可从 `tests/examples/river/three-way-river.spot.gto` 的三人河牌开始。

v1.3.0 收录 [20 条原创行动线的逐局结果、参考解及复现命令](benchmark-results/original-hands/README.md)。每种桌型均覆盖四条街。CLI 的 `public_strategy` 按各底牌到达当前节点的概率加权汇总动作频率，零到达概率节点输出空值。

v1.4.0 新增六人无加注底池的四人转牌决策，21 局均以 CFR、CFR+、DCFR 测试。固定原始预算的 63 组有 51 组达到误差门槛。逐局净 EV、NashConv、逐手决策及较长预算复测见 [逐局解读与全算法测试](benchmark-results/original-hands/algorithms.md)。

v1.4.1 提高 21 局中 CFR、DCFR 的 CTest 迭代预算，保留原精度门槛与 CFR+ 基线。本次 59/63 组达标，逐局预算、求解墙钟时间、进程 CPU 时间及并行 CTest 总历时见[实测报告](benchmark-results/original-hands/algorithms.md)。

v1.4.2 逐轮追踪两局普通 CFR 的外部遗憾，独立重算最佳响应，并定位到可以单独获利的具体行动。参见[多人 CFR 收敛调试报告](benchmark-results/original-hands/cfr-debug.md)。

v1.4.4 的普通 CFR 对每个可决策座位依次更新。只指定迭代轮数即可运行交替更新。工作量上限和 NashConv 早停阈值可分别从 CLI 指定或取消。[多人 CFR 的预算、耗时与独立最佳响应对拍](benchmark-results/original-hands/cfr-debug.md)

v1.4.5 给原创牌局按参考来源添加 CTest 标签，并新增三个来自独立外部引擎的翻后对拍。可按所需类别筛选，也可离线复验。见[测试分类](tests/README.md)和[外部翻后基准](tests/external_postflop/README.md)。

## 构建和测试

需要 C++17 编译器、CMake 3.16 或更高版本，以及 Python 3.9 或更高版本。要运行独立线性规划对拍，先在 CMake 使用的 Python 环境中安装 NumPy 和 SciPy。缺少任一依赖时，CTest 将这项标为 Skipped。以下命令可在 Linux、macOS 和 Windows PowerShell 中执行。

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel 4
cd build
ctest -C Release -L accuracy -j 4 --output-on-failure
```

| 在构建目录执行 | 用途 |
|---|---|
| `ctest -C Release --output-on-failure -j 4` | 全量验收，含牌局精度、规则、CLI 和 Study HTTP 接口 |
| `ctest -C Release -N -L accuracy` | 列出所有牌局精度测试 |
| `ctest -C Release -R '^math[.]three-way-odd-chip$' -V` | 单独核对三人平分奇数筹码 |
| `ctest -C Release -R '^action[.]six-handed-squeeze-overcall$' -V` | 从盲注回放六人挤压加注牌谱，再求解目标节点 |

**通过条件。** 每个牌局比较同一输入下有独立依据的指标。对期望值和频率使用绝对误差上限，偏差等于容差也通过。频率按百分点比较，EV 和 NashConv 使用该局面的收益单位。例如 GTO Mentor 河牌允许 EV 相差 0.015 BB、下注及跟注频率各相差 0.4 个百分点，同时要求 NashConv ≤ 0.03 BB。同值动作可以混合。若不同多人均衡可产生不同逐座收益，自由求解检查策略的单方偏离收益，固定参考策略后再逐座对拍。牌局中的座位、发牌、筹码和合法动作按规则核对。完整分组门限见 [数学单测](tests/MATH_CASES.md) 和 [公开牌局](tests/PUBLIC_CASES.md)。

GNU Make 的 `make test` 也会调用 CTest。只构建求解器可在配置时加 `-DBUILD_TESTING=OFF`。浏览器交互检查可在已安装 Playwright 和 Chromium 的机器上使用 `-DRIVER_BROWSER_TEST=ON` 启用。

| 目录 | 内容 |
|---|---|
| `include/`、`src/` | C++ 接口、求解核心、输入解析、CLI 和 WASM 入口 |
| `tests/examples/` | 按决策街归档的测试局面与行动回放，可直接传给 CLI |
| `math-oracles/` | 数学题的机器可读答案、逐题推导、可独立复验的策略证书 |
| `tests/` | CTest 注册、C++ 单测、CLI 回归和独立对拍程序 |
| `study/` | 本地学习页和 HTTP 服务 |

Git 标签 `baseline` 保存原始源码，`v1.1.0` 可查阅清理前的计时报告、CSV 和输出快照。

## 可复验的局面

| 可复验的局面 | 结果 |
|---|---|
| 6 人翻前，30BB，有两个 limper、CO 加注、BTN 冷跟、SB 挤压、CO 跟注。BTN 面对跟注或弃牌，后续全过牌 | 每手独立穷举 658,008 个公共牌面。AA 跟注净 EV +2.755858 BB，AKs 为 −6.266624 BB，弃牌都是 −2.5 BB。输入固定了每个对手的私牌，包括弃牌。 |
| 6 人转牌，短码全下，跟注后有主池和两个边池 | 在 2♥7♥9♣ 上对比 T♠ / 4♠。J♣8♣ 的跟注净 EV 从 +98.807870 变为 −83.333333 筹码，弃牌均为 −55。两张牌各枚举 1,296 个联合结果。 |
| 6 人、55 的薄利跟注，全牌堆、后续过牌 | 原始抽样器仅轮换花色就能翻转动作。当前抽样对全部 24 种花色置换保持相同结果。精确枚举下，跟注 −5.940562 筹码，弃牌 −6。 |
| GTO Mentor 河牌，20BB 底池、60BB 后手、27×39 个组合，75% 底池下注 | 2,000 轮的 IP 河牌 EV 为 11.1455 BB，下注 55.736%，对手跟注 57.163%。公开值分别为 11.15 BB、55.7%、57.2%。 |
| 河牌底池 20 筹码，含底牌阻挡和反加注 | 独立 81×81 矩阵给出 OOP 均衡 EV 0.561798 筹码。2,048 轮时，CFR、CFR+、DCFR 的 NashConv 分别为 0.100069、0.001086、0.025215 筹码。 |

公开解、两人和三人 Kuhn 扑克的参数与引用见 [公开题库](tests/PUBLIC_CASES.md)。[六人转牌测试](tests/complex_turn.py) 和 [翻前独立枚举](tests/complex_preflop.py) 核对具体节点的动作收益。六人整桌从翻前开始的广范围自由下注均衡仍缺少同参外部验证。

在后续各街只允许过牌的局面，输入 `initial_street_only 1` 和 `checkdown_exact 1` 可按每种兼容底牌组合穷举余下公共牌。也可以选择 `checkdown_samples 128` 使用固定样本，近乎无差异的行动对抽样误差尤其敏感。与公开解比对时，范围应为到达当前行动线后的条件范围，并对齐后续街下注菜单、抽水和 EV 口径。

## 运行求解器

构建完毕后，从项目根目录执行以下命令。

```sh
./build/river-gto solve tests/examples/river/three-way-river.spot.gto
./build/river-gto compact tests/examples/river/polarized-bet-10.spot.gto --algorithm cfr_plus --iterations 5000
./build/river-gto --profiles
```

### 设置迭代轮数、工作量和早停

| CLI 参数 | 可以填什么 | 缺省时 |
|---|---|---|
| `--iterations N` | 正整数。一次普通 CFR 迭代依次更新各个有决策的座位 | 使用输入文件的轮数。文件未写 `limits` 时默认 200 轮 |
| `--max-work N\|unlimited` | 正整数工作量上限，或 `unlimited` 取消文件中指定的上限 | 使用输入文件的 `limits` 工作量。文件未指定时无工作量上限 |
| `--target-nash-conv X\|none` | 非负有限数，单位与该局收益一致，或 `none` 关闭文件中的早停目标 | 使用输入文件的目标。文件未指定时按预算求解 |

命令行参数优先于牌局文件。举例，第 12 局运行 16,000 轮交替 CFR，并取消输入文件的工作量上限：

```sh
./build/river-gto solve tests/examples/turn/hand-12-3p-turn-bet-and-raise.spot.gto --algorithm cfr --iterations 16000 --max-work unlimited
```

要在 40 亿 work、最多 400,000 轮之内尝试求到 0.072 筹码，则使用：

```sh
./build/river-gto solve tests/examples/turn/hand-12-3p-turn-bet-and-raise.spot.gto --algorithm cfr --iterations 400000 --max-work 4000000000 --target-nash-conv 0.072 --timing
```

普通 CFR 的 JSON 包含实际完成的 `iterations`、消耗的 `work`、实际顺序 `cfr_update` 及 `stop_reason`。工作量先用尽时，求解器预留最终策略评估的工作量，返回可容纳的完整轮次；若一整轮加最终评估都容不下，则返回 `budget_exceeded`。迭代次数、work 与秒分别计量。节点数、深度和内存等资源设置仍单独生效。

在 Windows PowerShell 中，使用 Visual Studio 多配置生成器时，可执行文件通常在 `build/Release/river-gto.exe`。命令的参数相同。

比较算法耗时可给 `solve` 或 `compact` 添加 `--timing`。输出的 `timing.wall_seconds` 是 C++ 求解调用的实际历时，`timing.cpu_seconds` 是该进程消耗的 CPU 秒数。示例命令为 `./build/river-gto solve tests/examples/turn/hand-21-6p-limped-turn.spot.gto --algorithm dcfr --iterations 256000 --timing`。

## 第一次验收

1. 三人河牌示例中，三家各投 10，AA 赢 30 筹码底池。检查净 EV 为 `[20,-10,-10]`、三条策略都以概率 1 过牌、NashConv 为 0。
2. 将同一文件交给 `compact`。三个座位均未弃牌，应收到 `unsupported_mode` 并返回非零退出码。
3. 运行底池 20、下注 10 的双人混频题。查找根节点的 JJ、AA 以及下注后持 KK 的策略行。JJ 的下注频率应接近 1/3，AA 应几乎总下注，KK 应约以 2/3 跟注。首位净 EV 应接近 10/3。
4. 运行 `solve tests/examples/river/hidden-hand-best-response.spot.gto`。检查第二个座位的 best_response_utility_by_seat 为 −2.5。这个值能够识别根据对手未公开的手牌选择不同动作的错误。

[测试样例](tests/examples/)按决策街存放在 `preflop/`、`flop/`、`turn/` 和 `river/`。文件名使用小写字母、数字和短横线。`*.spot.gto` 是可直接求解的决策快照，同名 `*.replay.gto` 记录到达该快照的行动。两份文件放在同一街。独立预期见[基础局面的手算结果](math-oracles/basic-examples.md)和[22 组基础规则和手算案例](math-oracles/01-baseline.md)。

## 如何读结果

- `expected_utility_by_seat[i]` 表示所有人继续使用报告策略时，座位 i 的期望收益。筹码净 EV 包含从手牌开始已投入的筹码。外部死钱及抽水会改变逐座净 EV 之和。
- `best_response_utility_by_seat[i]` 固定其他玩家的策略，让座位 i 在其可观察的信息范围内优化行动。未公开的其他底牌、尚未发出的公共牌不能用于决定当前动作。
- `nash_conv` 等于各座位最佳响应增益之和，和 EV 使用同一单位。应结合底池大小解读。在附带的混频题中可直接与手算真值比较。在一般多人局面，有限轮迭代的策略质量由实际报告的偏离增益衡量。
- `history` 相对于本次求解的起点，`hand` 是该座位自己的底牌。逐行动的条件 EV 表示在此选定该行动一次，再按报告策略继续的期望收益。

## 建模边界

下注尺寸和允许发出的牌共同定义本次求解的博弈。扩大菜单、增加范围组合和增加后续街都可能显著增加工作量。与另一份策略比对时，应使用同一套筹码状态、牌堆、尺寸、收益单位和起始座位。

## 选一个有代表性的局面

| 想验证的现象 | 输入或文档 |
|---|---|
| 逐条查看 2 至 8 人、翻前至河牌的 84 条行动线 | [行动线说明](tests/replay-fixtures/action-lines.md)与[清单](tests/replay-fixtures/action-lines.json) |
| 在 2 至 8 人桌分别验证未知公共牌下的 AA/55 翻前跟注决策 | `tests/replay-fixtures/preflop-equity.md`，含 7 条完整回放和对应加权范围快照 |
| 翻前冷 4-bet、翻牌挤压后过牌加注、三人转牌领打等七条带独立范围的长线 | `tests/replay-fixtures/range-lines.md` |
| 八人桌中短码全下，转河牌两人继续争边池 | [回放](tests/examples/river/eight-handed-short-stack-side-pot.replay.gto)与[快照](tests/examples/river/eight-handed-short-stack-side-pot.spot.gto) |
| 精确检查混合策略、底牌阻挡、Omaha 用牌限制、奇数筹码 | [基础局面的手算结果](math-oracles/basic-examples.md)与[基准案例](math-oracles/01-baseline.md) |
| 在自己的 C++ 程序内调用 | `include/river_gto.hpp` 中的 legal_actions、replay、solve |

## CLI 输入

原生 CLI 接收以 `river-gto-v1` 起始的文本，`#` 后为行内注释；命令接受文件名或 `-` 表示标准输入。动作 `raise_to N` 中的 N 是本街总投入，包含该玩家本街先前投入。NLHE 每个组合给两张底牌，PLO4/PLO5 分别给四张或五张。

| 指令 | 字段和含义 |
|---|---|
| mode | `custom odd_chip_first chips_per_bb`，或将 custom 换成预设标识 |
| variant / utility | 牌种 `nlhe/plo4/plo5`。收益 `chip_ev/icm/pko/chip_ev_pko` |
| limits | `iterations threads max_nodes max_work max_depth max_joint_hands [max_policy_cells]` |
| state | `actor postflop_first current_bet last_full_raise raises_this_street minimum_bet external_dead_pot allow_limp allow_cold_call`。`allow_limp` 为 0 时禁止首入跟注，为 1 时允许所有位置首入跟注，为 2 时仅允许 SB 补齐盲注 |
| board / deck | 张数及两字符牌码。board 允许 0/3/4/5 张；deck 给出允许后续发出的牌，可包含已出现的公共牌。空牌堆使用标准牌堆 |
| seats / seat / hand | `seats N` 后，各座位依次给 `seat behind committed street_committed dead_committed folded last_acted_price range_count`，随后列 `hand weight CARD...`。last_acted_price 为 -1 表示本街尚未行动 |
| raises / bets / sizes | `raises street cap` 规定本街最多几次主动下注或加注。`bets street ...` 指无人下注时的尺寸、`sizes street ...` 指面对下注时的加注尺寸。街号为 0..3，可用到价整数、底池百分比、allin |
| 位置与历史 | `oop_bets/ip_bets/oop_raises/ip_raises street ...` 覆盖默认菜单。`preflop_override HISTORY ...` 指定翻前历史的额外尺寸约定 |
| posts / play / deal | 回放以已记入座位投入的强制盲注开始，`posts button sb_seat bb_seat sb bb`；之后各行如 `play 2 raise_to 6`、`play 0 fold`、`deal 2c 3d 7h` |
| lock | `lock seat history hand action=prob ...`，根历史写 `-`，全部手牌用 `*`，具体组合可写 `AsAh`。例见 hidden-hand-best-response.gto |
| straddle / rake | `straddle seat amount`，无 straddle 写 `-1 0`。`rake enabled fraction cap no_flop_no_drop`，份额用 0..1 |
| prizes / off_table / bounties | 各名次奖金、其他在赛选手筹码、`bounties cash_fraction progressive_value_factor by_seat...` |

跟注、底池、输赢和下注额的原生单位都是整数筹码。底池比例加注以补齐跟注之后的底池为基数。每手牌与范围权重共同构成模型，互斥组合剔除后归一化。回放只校验公开行动，求解快照的各座范围由输入方给出。需要再次评估固定策略时，可利用 lock 指定动作概率；最佳响应在给定锁约束内计算。

## 构建环境和奖金约定

内核以确定性单线程计算，`threads` 保留为预算接口参数。ICM 报告相对手牌开始时的奖金权益变化，支持桌外筹码，桌上加桌外最多 16 人。PKO 在该变化上加上击败对手的赏金收益；线性模式则加到净筹码 EV 上。赏金计入值为 bounty × [cash_fraction + (1−cash_fraction) × progressive_value_factor]，应按模型需要选择量纲和系数。

原附件只提供了部分可执行输入、接口草案及功能行为说明。包中的扩展字段、预设 ID 和序列化格式按本实现的公开约定提供。验收依据为手工真值、独立枚举和两种求解模式的交叉检查。

## 八人桌的抓诈唬门槛

[边池门槛](math-oracles/side-pot-threshold.md)的三道河牌题用同一条 8 人跨街行动线，只改变下注者的价值牌与诈唬牌权重。短码必胜主池，深码面对的跟注差额为 48，跟注后可争的边池为 208。由此可手算出诈唬比例的分界点 3/13；题库分别取 1/5、3/13、3/5，检验弃牌、无差异和跟注。在无差异局面，验收只比较动作价值及总频率。

## 本地 Study

编译后从项目根目录执行 `python3 study/server.py`，用浏览器打开 `http://127.0.0.1:8765/`。使用多配置 CMake 构建的 Windows 用户可执行 `py study/server.py --cli build/Release/river-gto.exe`。网页通过本机 CLI 求解，试牌时可分别选择全树、双人 Compact、快速翻前或翻后单街。快速模式用一名代表对手并按实际对手人数近似调整范围强弱。默认演示使用完整牌堆、实际座位和精确过牌至摊牌。可选择按各街菜单继续下注，或显式切换为 128 次抽样。超出预算时可缩小条件范围。原生 CLI 可以为后续街继续配置下注和加注。

## 下注重开的规则参考

短码加注重开下注权使用完整加注与累计增量判定。翻后最低下注为 100、首个下注是短码全下 20 时，未行动者如做普通加注，最小到价为 120。测试另行区分翻前短大盲。

- [Poker TDA 规则，Re-Opening the Bet](https://www.pokertda.com/view-poker-tda-rules/)
- [Montana 官方扑克规则，No-Limit Rules](https://www.dojmt.gov/wp-content/uploads/Official-Montana-Poker-Rule-Book-revised-May-2014-Finished-Draft.pdf)

## 逐手查询

`build/river-all-combos --csv hands.csv` 可导出六人桌河牌局面中 1,081 种小盲位底牌的动作概率、动作 EV 和到达率。此案例先从盲注回放到目标节点，再载入各座位的条件范围。多配置构建的可执行文件位于对应配置子目录中。
