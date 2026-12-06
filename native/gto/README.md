# RiverBench · C++23 GTO Solver

从一份有限牌局模型（座位、底牌范围、公共牌、可发牌、下注尺寸及收益规则）出发，计算各信息集上每个动作的平均概率。输出按座位给出策略 EV、单方最佳响应 EV 和 NashConv。可从 `tests/examples/river/three-way-river.spot.gto` 的三人河牌开始。

普通 CFR 按座位交替更新。CLI 可独立设置迭代数、工作量上限和 NashConv 早停阈值。

## CFR 算法实现

每种算法在自己的 `.cpp` 中维护训练状态、遍历顺序和更新公式。三种精确求解器各自实现博弈树和策略评估，发牌与摊牌收益由 `spot/dealer.cpp` 提供。每个信息集先对动作的正累积遗憾值归一化。全部非正时使用均匀策略。全树平均策略按玩家自己的到达概率加权，节点锁定的策略同样参与后续到达概率计算。

| 实现 | 一轮结束时的更新 | 平均策略的轮次权重 |
| --- | --- | --- |
| [普通 CFR](src/algorithms/cfr.cpp) | 累加有符号的反事实遗憾 | 1 |
| [CFR+](src/algorithms/cfr_plus.cpp) | 合并本轮增量后把负值截为零 | $t$ |
| [DCFR](src/algorithms/dcfr.cpp) | 正值乘以 $t^{1.5}/(t^{1.5}+1)$，负值乘以 $1/2$ | $t^2$ |

局面求解器的全树和紧凑树使用交替 CFR+ 时，双人平均策略采用第一位玩家本轮更新之后、第二位玩家本轮更新之前的策略。多人沿座位顺序推广这个取样时点。Catalog 的全树、离线 Compact 和两个 packed WASM 入口保留同步更新。面对固定对手且每条路径只有一次自由决策时，局面求解器的全树模式可直接计算最佳行动。

CFR、CFR+ 和 DCFR 各自在其实现文件中提供外部采样模式。外部采样沿机会和对手策略抽样，并展开当前训练玩家的所有行动。局面求解器采样运行 DCFR 时，按该训练种子的全局轮次折扣，稀疏访问的信息集会补上中间各轮的折扣。平均策略用独立的全支持路径估计。部分 NLHE 场景采用分批的采样 CFR+，同一信息集在批内保持策略固定，先累加带符号的增量，再截断。采样结果中的 `updateRule` 和 `maxRegretBatch` 给出规则和最大批长。

跨街采样信息集保留起始私牌观察及后续每条街的成牌类别。单街多人 NLHE 的权益分桶由独立的先导发牌估计，同一玩家在本街的决策使用一致的分组，根节点行动玩家还按成牌类别细分。每个具体手牌的根节点 EV 和牌频分别报告。Omaha 的多个加权范围按各座位权重的乘积、以底牌互不冲突为条件独立发牌。小范围预先枚举合法组合，大范围分组抽取并重新抽取相冲突的两个组。

原论文见 [Zinkevich 等的 CFR](https://papers.nips.cc/paper/3306-regret-minimization-in-games-with-incomplete-information)、[Tammelin 的 CFR+](https://arxiv.org/abs/1407.5042)、[Brown 与 Sandholm 的 DCFR](https://arxiv.org/abs/1809.04040) 和 [Lanctot 等的 MCCFR](https://papers.nips.cc/paper/3713-monte-carlo-sampling-for-regret-minimization-in-extensive-games)。

## Study 卡片中的 NashConv

翻后采样 MCCFR 在能完整展开的公共行动树（最多 1,024 个节点）上验证返回策略。两个训练种子的平均策略在每个信息集等权合并。验证器冻结这份策略，依次让每个座位单独改变打法，再求所有座位改进收益的总和。最佳应对只能使用行动时已知的私牌和公共牌，并遵守节点锁定。

- **全部枚举**。当底牌范围与合法后续发牌可在验证预算内枚举时，按范围权重计算模型内 NashConv。数值达到设置里的阈值即可停止。
- **固定验证发牌**。更大的范围使用独立验证发牌，显示该有限发牌模型的 NashConv 和发牌数。对于独立抽样的 NLHE 筹码 EV，另算原模型 NashConv 的单侧 95% 上界。每个检查点使用独立于训练的发牌种子，并为所有计划检查分配总错误概率。只有上界达到阈值时才据此停止。Omaha 和奖金效用在抽样验证时展示有限发牌结果。
- **翻前单座上界**。部分 NLHE 翻前现金底池支持独立的最大单座应对收益上界阈值（BB）。启用后，验证器在返回的合并策略上检查各行动座位，给出覆盖座位和检查点的 95% 上界。单座阈值与总 NashConv 分开设置。
- **采样应对收益**。对拟合出的应对策略做留出发牌评估，可以为负，只作诊断。

采样早停默认关闭。设置阈值后，在第 4、8、16……轮和最后一轮检查。卡片同时报告实际训练轮数、预算和停止原因。公共树超过预算时保留训练结果，按迭代上限停止。

## 构建和测试

CLI 和浏览器 WASM 都以 C++23 编译。结果 JSON 中的 `engine: "cpp17"` 是已有前端、缓存和外部调用方依赖的协议标识。

需要支持显式对象形参、`std::views::zip` 和 `std::ranges::to` 的 C++23 工具链（已验证 GCC 14.2 和 Emscripten 7.0.3）、CMake 3.20 或更高版本，以及 Python 3.9 或更高版本。要运行独立线性规划对拍，先在 CMake 使用的 Python 环境中安装 NumPy 和 SciPy。缺少任一依赖时，CTest 将这项标为 Skipped。以下命令可在 Linux、macOS 和 Windows PowerShell 中执行。

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel 4
cd build
ctest -C Release -L accuracy -j 4 --output-on-failure
```

| 在构建目录执行 | 用途 |
|---|---|
| `ctest -C Release --output-on-failure -j 4` | 全量验收，含牌局精度、规则、CLI 和 WASM 接口 |
| `ctest -C Release -N -L accuracy` | 列出所有牌局精度测试 |
| `ctest -C Release -R '^math[.]three-way-odd-chip$' -V` | 单独核对三人平分奇数筹码 |
| `ctest -C Release -R '^action[.]six-handed-squeeze-overcall$' -V` | 从盲注回放六人挤压加注牌谱，再求解目标节点 |

测试类别及运行命令见[测试说明](tests/README.md)。

GNU Make 的 `make test` 也会调用 CTest。只构建求解器可在配置时加 `-DBUILD_TESTING=OFF`。

| 目录 | 内容 |
|---|---|
| `include/`、`src/` | C++ 接口、求解核心、输入解析、CLI 和 WASM 入口 |
| [src/spot/](src/spot/) | 局面求解器。CLI 和 WASM 共用 `spot::solve`。它读取模型并回放行动线，交给具名后端求解，返回当前玩家的根策略与可用的评估值。MCCFR 通过 `dealer` 抽取兼容的手牌和公共牌 |
| `tests/examples/` | 按决策街归档的测试局面与行动回放，可直接传给 CLI |
| `math-oracles/` | 机器可读的预期答案及可独立复验的策略证书 |
| `tests/` | CTest 注册、C++ 单测、CLI 回归和独立对拍程序 |

在后续各街只允许过牌的局面，输入 `initial_street_only 1` 和 `checkdown_exact 1` 可按每种兼容底牌组合穷举余下公共牌。也可以选择 `checkdown_samples 128` 使用固定样本，近乎无差异的行动对抽样误差尤其敏感。与公开解比对时，范围应为到达当前行动线后的条件范围，并对齐后续街下注菜单、抽水和 EV 口径。

### 直接编译 CLI

公共头文件位于 `include/gto.hpp`。从工程根目录可以用 GCC 直接构建 CLI：

```sh
g++ -std=c++23 -O2 -DRIVER_ENABLE_CFR -Iinclude -Isrc src/cli.cpp src/game.cpp src/parse.cpp src/solver.cpp src/algorithms/*.cpp src/spot/*.cpp -o river-gto
```

在另一个 C++ 工程里使用 RiverBench 时，将 `include/` 添加到该工程的头文件搜索路径，然后使用 `#include <gto.hpp>`。链接 CMake 的 `river_gto` 目标会自动获得这个搜索路径。

### 接入自己的局面求解器

C++ 调用 `spot::solve_policy(problem, "my_policy")` 即可取得当前行动玩家按手牌划分的策略。每行包含合法动作和概率，未评估的 EV、到达概率和 NashConv 可以留空。直接推理使用默认的零轮预算和 `completed` 停止原因。[公共接口](include/solver.hpp)

在一个 C++ 文件里实现 `riverbench::spot::find_backend(name, budget)`，匹配名字时返回接收 `(const Problem&, Progress)` 的可调用对象。对象可以捕获模型和推理所需配置。CMake 的默认构建包含 CFR 系列，可以同时接入新后端。以下配置仅构建扑克规则、局面入口和指定后端。测试中的小型网络演示了完整的接法。[示例实现](tests/native/policy_network.cpp)

```sh
cmake -S . -B build-policy -DRIVER_ENABLE_CFR=OFF -DRIVER_SPOT_BACKEND_SOURCE=/absolute/path/to/policy.cpp
cmake --build build-policy --config Release
```

CLI 与 WASM 的 v2 模型接受 `backend my_policy`。TypeScript 使用 `prepareSpotPolicyPlan(query, 'my_policy', { iterations: 0 })` 和 `solveSpotPolicy(plan, wasm)`。已有模型继续使用 `algorithm cfr_plus` 等标记。显式选择 `backend mccfr update_rule dcfr` 时，采样路径会使用 DCFR 更新权重。

## 运行求解器

构建完毕后，从项目根目录执行以下命令。

```sh
./build/river-gto solve tests/examples/river/three-way-river.spot.gto
./build/river-gto compact tests/examples/river/polarized-bet-10.spot.gto --algorithm cfr_plus --iterations 5000
./build/river-gto --profiles
```

### 按模型和行动线求解指定局面

将牌局模型和行动线分别保存为 UTF-8 文本，运行 `solve-spot` 可得到回放后当前决策点的策略。复现 Study 页面的请求时，这两个文件分别对应 `plan.model` 和 `plan.trace`。原生程序与 WASM 返回相同格式的根节点 JSON。

```sh
./build/river-gto solve-spot spot.model spot.trace
```

已有脚本使用的 `river-gto study MODEL TRACE` 是 `solve-spot` 的兼容别名。保存的行动线可以继续使用 `sampled_study` 和 `study_locks` 标记，通用采样结果写入 `sampledStudy` 字段。

NL25 六人桌 30 BB 的 UTG 首入节点采用外部采样 MCCFR，并按所选算法更新遗憾值。求解器用两组独立随机牌局训练，按 169 类共享策略。该模型只在翻前下注，允许开到 2.5 BB、反加到 8 BB 或全下，抽水为 5% 且封顶 4 BB，无翻牌不抽水。每轮每组训练 98,304 个牌局。返回的 `sampledPreflop` 包含更新规则、评估样本数及两组整体频率的最大差值。该模式返回 `nashConv: null`。

其他实时局面从原生回放状态出发，使用实际在池座位、抽水和收益规则。求解会按完整有效牌堆发牌，已观察行动以公开牌和动作强度模型更新每座范围。Hold’em 使用合法的具体组合，Omaha 的有历史节点使用完整牌空间抽取的范围候选。翻后最多四座开局的子树继续模拟有限后续下注，更多座位的模型使用过牌至摊牌延续。浏览器显示已覆盖的下注街、采样预算和两次求解频差。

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

普通 CFR 和 DCFR 的 JSON 包含实际完成的 `iterations`、消耗的 `work`、实际顺序 `cfr_update` 和 `stop_reason`。当至少三名玩家有可调整的决策时，DCFR 逐席交替更新，每轮更新各座位一次。普通 CFR 和交替 DCFR 会预留最终策略评估的工作量。求解器在可容纳的完整轮次结束时返回结果，工作量不足以完成一轮及最终评估时返回 `budget_exceeded`。迭代次数、work 与秒分别计量。节点数、深度和内存等资源设置仍单独生效。

在 Windows PowerShell 中，使用 Visual Studio 多配置生成器时，可执行文件通常在 `build/Release/river-gto.exe`。命令的参数相同。

比较算法耗时可给 `solve` 或 `compact` 添加 `--timing`。输出的 `timing.wall_seconds` 是 C++ 求解调用的实际历时，`timing.cpu_seconds` 是该进程消耗的 CPU 秒数。示例命令为 `./build/river-gto solve tests/examples/turn/hand-21-6p-limped-turn.spot.gto --algorithm dcfr --iterations 256000 --timing`。

[测试样例](tests/examples/)按决策街存放。`*.spot.gto` 是可直接求解的快照，同名 `*.replay.gto` 记录到达快照的行动。

## 如何读结果

- `expected_utility_by_seat[i]` 表示所有人继续使用报告策略时，座位 i 的期望收益。筹码净 EV 包含从手牌开始已投入的筹码。外部死钱及抽水会改变逐座净 EV 之和。
- `best_response_utility_by_seat[i]` 固定其他玩家的策略，让座位 i 在其可观察的信息范围内优化行动。未公开的其他底牌、尚未发出的公共牌不能用于决定当前动作。
- `nash_conv` 等于各座位最佳响应增益之和，和 EV 使用同一单位。应结合底池大小解读。在附带的混频题中可直接与手算真值比较。在一般多人局面，有限轮迭代的策略质量由实际报告的偏离增益衡量。
- `history` 相对于本次求解的起点，`hand` 是该座位自己的底牌。逐行动的条件 EV 表示在此选定该行动一次，再按报告策略继续的期望收益。

## 建模边界

下注尺寸和允许发出的牌共同定义本次求解的博弈。扩大菜单、增加范围组合和增加后续街都可能显著增加工作量。与另一份策略比对时，应使用同一套筹码状态、牌堆、尺寸、收益单位和起始座位。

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
| raises / bets / sizes | `raises street cap` 规定本街最多几次主动下注或加注。`bets street ...` 指无人下注时的尺寸、`sizes street ...` 指面对下注时的加注尺寸。街号为 0..3，可用到价整数、底池百分比、minraise（当前最小合法加注到价）、allin |
| 位置与历史 | `oop_bets/ip_bets/oop_raises/ip_raises street ...` 覆盖默认菜单。`preflop_override HISTORY ...` 指定翻前历史的额外尺寸约定 |
| posts / play / deal | 回放以已记入座位投入的强制盲注开始，`posts button sb_seat bb_seat sb bb`；之后各行如 `play 2 raise_to 6`、`play 0 fold`、`deal 2c 3d 7h` |
| lock | `lock seat history hand action=prob ...`，根历史写 `-`，全部手牌用 `*`，具体组合可写 `AsAh`。例见 hidden-hand-best-response.gto |
| straddle / rake | `straddle seat amount`，无 straddle 写 `-1 0`。`rake enabled fraction cap no_flop_no_drop`，份额用 0..1 |
| prizes / off_table / bounties | 各名次奖金、其他在赛选手筹码、`bounties cash_fraction progressive_value_factor by_seat...` |

跟注、底池、输赢和下注额的原生单位都是整数筹码。底池比例加注以补齐跟注之后的底池为基数。每手牌与范围权重共同构成模型，互斥组合剔除后归一化。回放只校验公开行动，求解快照的各座范围由输入方给出。需要再次评估固定策略时，可利用 lock 指定动作概率；最佳响应在给定锁约束内计算。

## 构建环境和奖金约定

内核以确定性单线程计算，`threads` 保留为预算接口参数。ICM 报告相对手牌开始时的奖金权益变化，支持桌外筹码，桌上加桌外最多 16 人。PKO 在该变化上加上击败对手的赏金收益；线性模式则加到净筹码 EV 上。赏金计入值为 bounty × [cash_fraction + (1−cash_fraction) × progressive_value_factor]，应按模型需要选择量纲和系数。

原附件只提供了部分可执行输入、接口草案及功能行为说明。包中的扩展字段、预设 ID 和序列化格式按本实现的公开约定提供。验收依据为手工真值、独立枚举和两种求解模式的交叉检查。

## 下注重开的规则参考

短码加注重开下注权使用完整加注与累计增量判定。翻后最低下注为 100、首个下注是短码全下 20 时，未行动者如做普通加注，最小到价为 120。测试另行区分翻前短大盲。

- [Poker TDA 规则，Re-Opening the Bet](https://www.pokertda.com/view-poker-tda-rules/)
- [Montana 官方扑克规则，No-Limit Rules](https://www.dojmt.gov/wp-content/uploads/Official-Montana-Poker-Rule-Book-revised-May-2014-Finished-Draft.pdf)

## 逐手查询

`build/river-all-combos --csv hands.csv` 可导出六人桌河牌局面中 1,081 种小盲位底牌的动作概率、动作 EV 和到达率。此案例先从盲注回放到目标节点，再载入各座位的条件范围。多配置构建的可执行文件位于对应配置子目录中。
