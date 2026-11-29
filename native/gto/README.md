# RiverBench · C++17 GTO Solver

从一份有限牌局模型（座位、底牌范围、公共牌、可发牌、下注尺寸及收益规则）出发，计算各信息集上每个动作的平均概率。输出按座位给出策略 EV、单方最佳响应 EV 和 NashConv。可用附件的 three-way-river.gto 直接开始。

## 构建和运行

源码构建需要支持 C++17 的编译器，可选 CMake 或 GNU Make。发行包还附带静态链接的 Linux x86-64 可执行文件，可直接执行 `./bin/linux-x86_64/river-gto --help`。以下 CMake 命令在项目根目录执行：

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel
./build/river-gto solve examples/three-way-river.gto
./build/river-gto compact examples/polarized-bet-10.gto --algorithm cfr_plus --iterations 5000
./build/river-gto --profiles
```

在 Windows PowerShell 中，使用 Visual Studio 多配置生成器时，可执行文件通常在 `build/Release/river-gto.exe`。命令的参数相同。

## 第一次验收

1. 三人河牌示例中，三家各投 10，AA 赢 30 筹码底池。检查净 EV 为 `[20,-10,-10]`、三条策略都以概率 1 过牌、NashConv 为 0。
2. 将同一文件交给 `compact`。三个座位均未弃牌，应收到 `unsupported_mode` 并返回非零退出码。
3. 运行底池 20、下注 10 的双人混频题。查找根节点的 JJ、AA 以及下注后持 KK 的策略行。JJ 的下注频率应接近 1/3，AA 应几乎总下注，KK 应约以 2/3 跟注。首位净 EV 应接近 10/3。
4. 运行 `solve examples/hidden-hand-best-response.gto`。检查第二个座位的 best_response_utility_by_seat 为 −2.5。这个值能够识别根据对手未公开的手牌选择不同动作的错误。

`examples/README.md` 给出局面与手算结果的对应关系。`tests/manual-oracles.md` 保留开发前固定的题库，仓库的首个提交仅包含该文件。下载包内保留可离线查看的 Git 历史。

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
| 逐条查看 2 至 8 人、翻前至河牌的 84 条行动线 | `examples/action-lines/README.md` 与同目录 `manifest.json` |
| 在 2 至 8 人桌分别验证未知公共牌下的 AA/55 翻前跟注决策 | `examples/preflop-equity/README.md`，含 7 条完整回放和对应加权范围快照 |
| 翻前冷 4-bet、翻牌挤压后过牌加注、三人转牌领打等七条带独立范围的长线 | `examples/range-lines/README.md` |
| 八人桌中短码全下，转河牌两人继续争边池 | `examples/range-lines/eight-handed-short-stack-side-pot.{replay,spot}.gto` |
| 精确检查混合策略、底牌阻挡、Omaha 用牌限制、奇数筹码 | `examples/README.md` 与 `tests/manual-oracles.md` |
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

Linux 下也可在项目根目录直接执行 `make -j2`。内核以确定性单线程计算，`threads` 保留为预算接口参数。ICM 报告相对手牌开始时的奖金权益变化，支持桌外筹码，桌上加桌外最多 16 人。PKO 在该变化上加上击败对手的赏金收益；线性模式则加到净筹码 EV 上。赏金计入值为 bounty × [cash_fraction + (1−cash_fraction) × progressive_value_factor]，应按模型需要选择量纲和系数。

原附件只提供了部分可执行输入、接口草案及功能行为说明。包中的扩展字段、预设 ID 和序列化格式按本实现的公开约定提供。验收依据为手工真值、独立枚举和两种求解模式的交叉检查。

## 八人桌的抓诈唬门槛

`examples/side-pot-threshold/` 的三道河牌题用同一条 8 人跨街行动线，只改变下注者的价值牌与诈唬牌权重。短码必胜主池，深码面对的跟注差额为 48，跟注后可争的边池为 208。由此可手算出诈唬比例的分界点 3/13；题库分别取 1/5、3/13、3/5，检验弃牌、无差异和跟注。在无差异局面，验收只比较动作价值及总频率。

## 本地 Study

编译后从项目根目录执行 `python3 study/server.py`，用浏览器打开 `http://127.0.0.1:8765/`。使用多配置 CMake 构建的 Windows 用户可执行 `py study/server.py --cli build/Release/river-gto.exe`。网页通过本机 CLI 求解，试牌时可分别选择全树、双人 Compact、快速翻前或翻后单街。快速模式用一名代表对手并按实际对手人数近似调整范围强弱。网页全树保留当前局面的原座位，后续街过牌至摊牌。原生 CLI 可以为后续街继续配置下注和加注。

## 下注重开的规则参考

短码加注重开下注权使用完整加注与累计增量判定。翻后最低下注为 100、首个下注是短码全下 20 时，未行动者如做普通加注，最小到价为 120。测试另行区分翻前短大盲。

- [Poker TDA 规则，Re-Opening the Bet](https://www.pokertda.com/view-poker-tda-rules/)
- [Montana 官方扑克规则，No-Limit Rules](https://www.dojmt.gov/wp-content/uploads/Official-Montana-Poker-Rule-Book-revised-May-2014-Finished-Draft.pdf)

## 一键复验

在项目根目录运行 `make test`；CMake 构建可运行 `ctest --test-dir build -C Release --output-on-failure`。数值结果、最坏误差、独立枚举方式和浏览器复验见 `tests/RESULTS.md`。

## 数学单元测试与逐手查询

运行 `make native-test` 执行 49 项既有 API 检查、118 道手算局面以及六人桌的 1,081 种河牌底牌逐手对拍。在该六人桌范例中，先按完整历史调用 replay，再给当前节点填入每个座位的条件范围。执行 `build/river-all-combos --csv hands.csv` 导出每个合法底牌组合的完整动作概率、动作 EV 和到达率。[逐题运行说明](tests/MATH_CASES.md) · [完整算法与速度报告](benchmark-results/gto-solver-test-report.html) · [逐手查询示例输出](benchmark-results/six-max-1081-hands.csv)
