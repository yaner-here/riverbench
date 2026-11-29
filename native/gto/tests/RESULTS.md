# 独立验收记录

在 Linux x86_64、GCC 14.2.0、Python 3.12.14 下编译并执行。公共 API 测试仅包含交付的头文件，CLI 对拍通过子进程读写文本及 JSON。手算真值在开发前提交，见 `tests/manual-oracles.md`。

| 验收组 | 实际结果 | 比较对象 |
|---|---:|---|
| C++17 公开 API | 49/49 通过 | 冻结的 R1–R22；锁定策略、信息集 BR、单方强制动作的条件 EV、退回未跟注金额、抽水、ICM 与赏金、四街和预算错误 |
| CLI 固定样例 | 29/29 通过 | 可执行样例的 EV、BR、NashConv 或指定错误码；含八人边池门槛三例 |
| 2–8 人桌四街行动线 | 84/84 通过 | 28 格各 3 条，逐条执行 `replay` 和 `solve`。核对行动者、公共牌、牌价、上次完整加注、每座位投入和剩余筹码、弃牌和上次行动价格、合法动作及解析 EV |
| 不同牌面和加权范围的长线 | 7/7 通过 | 逐条回放后核对独立快照、求解时检查归一化、EV 守恒、BR 和 NashConv；其中 4 个双人翻后快照额外核对 Compact 的每个信息集和动作概率 |
| 翻前未知公共牌与三次下注 | 7/7 通过 | 2–8 人桌，核对回放、按范围与 4/9 胜率推导的逐座 EV、AA/55 跟注频率及 NashConv |
| Study HTTP | 通过 | 三人桌行动回放、三种全树算法、两种近似模式、三人 Compact 错误与两人留池 Compact；实际启动本机服务 |
| Study 真实浏览器 | 通过 | Qt WebEngine 5.15.2 / Chromium 83.0.4103.122 中，操作跟注、过牌、发翻牌、撤销、切换桌型、三人 Compact 错误提示和单街求解，检查 IndexedDB 的未命中、命中与绕过缓存 |
| 随机范围/发牌差分 | 60 局 × 2 模式通过 | 固定种子 20261129。NLHE、PLO4、PLO5 各 20 局。独立枚举五张牌和合法双手，对每个底牌组合单独归一化后续牌；与程序比较净 EV |
| 独立穷举两个玩家的纯策略最佳响应 | 6/6 通过 | 含 check、bet、fold、call、raise 和 check-raise 的树，在两个入口分别运行 1、3、23 轮，直接穷举每副私牌的所有纯策略并独立计算逐座 BR、EV 和 NashConv |
| ASan 和 UBSan | 核心 API 49/49 通过 | 源码直接插桩编译。当前容器的进程追踪不支持 LeakSanitizer，此轮关闭泄漏检查 |

### 数值结果

84 个行动快照使用 256 轮 CFR+。逐座 EV 对已知均衡 EV 的最大绝对偏差为 **0.0799745305 筹码**，最大 NashConv 为 **0.0989293622 筹码**，均在 `8p-river-A`。按各自起始底池归一化，最大 EV 偏差为 **0.0760042%**（`8p-flop-A`），最大 NashConv 为 **0.0852814%**（`8p-turn-A`）。预设验收上限分别为 max(0.05 筹码，底池的 0.3%) 与 max(0.10 筹码，底池的 0.5%)。128 轮首测有两个 8 人局面的 EV 偏差略超首项上限，迭代数增至 256 后通过，沿用原上限。

7 个加权范围长线中，最大实测 NashConv 为 **0.38915108 筹码**（`seven-handed-cold-four-bet`）。这组的真值覆盖公开状态与合法动作，复杂范围的均衡 EV 未作解析断言。

未知公共牌的七个翻前局面中，最大逐座 EV 绝对误差和最大 NashConv 均为 0.000276967142 筹码，两副根节点底牌的跟注率均在各自解析值的 0.005 以内。八人边池的三份输入中，反事实强制弃牌均为 −74，强制跟注分别为 −80.4、−74、+2.8。低于门槛的弃牌率为 99.9999245%，高于门槛的跟注率为 99.9999821%，临界组只断言跟注和弃牌概率和接近 1。

三个极化河牌混频例在 20,000 轮下覆盖可用的 15 个模式/算法/下注额组合，均满足频率绝对误差 ≤ 0.02、逐座 EV 误差 ≤ 0.05 筹码、NashConv ≤ 0.10 筹码。确定性基准和独立参考求值默认使用 1e-8 的绝对误差。

### 复验

在项目根目录执行。已有 `build/river-gto` 和 `build/libriver_gto.a` 时可单独运行以下命令。

```sh
g++ -std=c++17 -O2 -Iinclude tests/acceptance.cpp build/libriver_gto.a -o /tmp/river-acceptance
/tmp/river-acceptance
python3 tests/blackbox.py build/river-gto
python3 tests/action_lines.py build/river-gto
python3 tests/study.py build/river-gto
```

```sh
g++ -std=c++17 -O1 -g -fno-omit-frame-pointer -fsanitize=address,undefined -Iinclude tests/acceptance.cpp src/solver.cpp src/game.cpp -o /tmp/river-acceptance-san
ASAN_OPTIONS=detect_leaks=0 /tmp/river-acceptance-san
```

短首注的补充规则测试涵盖最小下注为 100 时，对方短码首注 20 后，未行动者的普通加注下限为 120，已过牌玩家仅可跟注或弃牌。短大盲测试另外核对三人局的完整盲注跟注额和底池。

Study 浏览器初测发现 Chromium 83 未提供 replaceChildren 方法，初始化渲染中断。改用 textContent 清空元素后，上表列出的交互全部通过。缓存仅查和优先命中时均未发送额外求解请求。具备现代 Chromium 和 Python Playwright 的环境也可以执行 `python3 tests/study.py build/river-gto --browser` 复验交互。

CLI 首次回放 `play 0 raise_to 6` 时，将尺寸读成了 `:6`，在第 23 行返回 `invalid_input`。实现已改用动作前缀的实际长度。修复后重跑了本记录中的 CLI 组，包括节点锁和多次加注长线。对拍使用独立手算、枚举和公共 API；没有原版程序的逐字节比对，也没有无限尺寸树、任意多人策略或一般大范围的全局收敛证明。
