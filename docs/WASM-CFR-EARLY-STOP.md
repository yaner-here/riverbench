# RiverBench 全树 WASM 的 CFR 早停方案

建议先实现**可选的模型内 NashConv 达标停**。保留最大迭代数，每隔若干轮评估一次将要返回的平均策略，达到用户指定的阈值即停止。阈值默认留空，继续按迭代数运行。耗时上限可以作为独立的停止条件。平台期、策略变化和训练 regret 可以用于诊断，首版的质量达标判定使用可核验的 NashConv。

## 用什么判断达标

固定策略组合 `σ` 后，计算每个玩家单方面切换到合法最优反应能增加多少期望收益，再把所有玩家的增益相加。这个和就是 NashConv。平均策略应沿用引擎当前的策略平均方式，包括自身到达权重和算法的迭代加权。经典 CFR 的有限轮近似均衡论证以两人零和、完全回忆及平均策略为条件。多人、抽水和奖金模型可以测单方偏离收益，但两人零和的收敛结论不能直接外推。两人常和场景中，OpenSpiel 所称的 exploitability 是 NashConv 除以 2，比较外部阈值时要先对齐定义和单位。 [CFR 原论文，第 2.3 节和定理 2、3](https://proceedings.neurips.cc/paper/2007/file/08d98638c6fcd194a4b1e6992063e944-Paper.pdf) · [OpenSpiel 指标实现](https://github.com/google-deepmind/open_spiel/blob/master/open_spiel/python/algorithms/exploitability.py#L109-L185)

PioSOLVER 的官方接口已提供按目标精度停止，目标可用筹码或当前底池比例表达。这个接口可以作为配置交互的参考，阈值应在 RiverBench 的模型上重新校准。RiverBench 现有结果把筹码 NashConv 换算为 BB，把奖金效用换算为奖金池百分点。首版阈值沿用这两种显示单位，避免 C++ 评估值、UI 和测试出现不同口径。现金局若以后增加底池百分比，可按根节点底池换算，且应明确是 `NashConv / 根底池`。 [PioSOLVER 官方 UPI](https://piosolver.com/docs/upi/commands/#set_accuracy) · [RiverBench 单位换算](../app/features/study/public/solver/full-tree.ts#L25-L30)

## 哪些停止条件适合使用

| 条件 | 能回答的问题 | 建议 |
| --- | --- | --- |
| 平均策略 NashConv 达标 | 当前策略在求解模型里还能被单方改进多少 | 用于质量早停。按信息集求最优反应，保持响应者只使用可见信息。 |
| NashConv 进入平台期 | 最近几个检查点之间还有多少改进 | 适合提示收益变小。高位平台和短暂回升都可能出现，先记录再考虑作为单独的停止模式。 |
| EV、行动频率或策略距离很稳定 | 输出在一段时间内变化是否很小 | 适合界面稳定性诊断。逐手看时以到达权重聚合，并单看重要手型，避免整体统计盖住局部漂移。 |
| 训练 regret 很小 | 训练过程的某种遗憾量是否小 | 用于诊断。理论界要求正确的累积、权重和定义，不能把 CFR+ 截断或 DCFR 折扣后的内部值直接当作可比较的 NashConv。 |
| 时间或迭代预算耗尽 | 这次运行还允许投入多少资源 | 保留最大轮数，时间上限可选且单独报告停止原因。整轮或检查点结束时停止属于软时限。 |

CFR+ 的论文在部分小博弈中观察到平均策略的 exploitability 波动。DCFR 论文使用折扣后的 regret 和策略平均。因此，连续几次变动很小、当前策略稳定，或者使用了特定 CFR 变体，都不能单独判定质量足够。已有 RiverBench 实时采样路径的跨种子稳定性检查也可作诊断参考。 [CFR+ IJCAI 论文，图 2](https://ijcai.org/proceedings/2015/0097.pdf) · [DCFR 原论文](https://arxiv.org/abs/1809.04040) · [RiverBench 稳定性检查](../app/data/public/live-preflop.ts#L141-L180)

## 首版 C++ 接入

1. 在 `SolveOptions` 增加可选的目标 NashConv、最少迭代数与检查间隔。目标留空表示关闭质量早停。可先给试验版设为至少 20 轮、之后每 10 轮检查一次，仍以用户设置的最大轮数为上限。50 轮上限对应 20、30、40 和终局 50 的检查点。若最大轮数低于最少迭代数，则只做最终评估。这些数字是实验起点，默认目标仍应由试验决定。 [当前配置类型](../native/gto/include/river_gto.hpp#L106-L122)
2. 将当前 `step(max_iterations)` 改为按检查点推进。在独立评估状态里读取平均策略，复用树、联合底牌和终局收益缓存，从信息集聚合反事实收益后再为响应者选择最优动作。当前 `finalize()` 会覆盖 `row.policy` 并写入 BR、reach 和动作 EV，`SolveSession::finalize()` 还会关闭训练会话。检查点应使用独立的评估缓冲，避免继续训练时带入这些状态。常规检查只产出指标和每席位差值，结束后再生成策略行。 [当前训练与结束路径](../native/gto/src/tree/exact_tree.cpp#L766) · [会话生命周期](../native/gto/src/solver.cpp#L47) · [最佳反应的按信息集计算](https://ijcai.org/proceedings/2011/54)
3. 当检查点数值有限且 `NashConv <= 目标`，返回该检查点的平均策略和实测质量。用 `target_reached`、`iteration_limit`、`time_limit` 等原因向调用方传递结果。重复计算同一策略的最终评估可以等评估状态安全复用后再省。若后续启用时间限制，使用单调时钟，记录建树、采样、训练和评估的用时，按安全点退出。保持已有明确失败状态，避免预算失败被显示成质量达标。 [当前 C++ 与 WASM 返回路径](../native/gto/src/wasm_api.cpp#L525-L552)

每次 NashConv 检查会增加一次策略遍历和最佳反应聚合。已有开源 DCFR 实现每 10 轮和预算末尾测一次 exploitability，可作为检查频率的试验起点。以 50 轮为例，20、30、40 是额外检查，50 轮沿用最终评估。最终是否省时取决于提前省下的训练时间和这些检查的成本。 [Postflop Solver 的停止循环](https://github.com/b-inary/postflop-solver/blob/main/src/solver.rs)

## 发牌采样与模型边界

Study 全树在翻前和翻牌使用代表底牌、简化下注尺寸和后续过牌摊牌，每组兼容底牌通常从合法牌堆采样 32 次。C++ 用固定随机种子生成牌堆排列，为所有轮复用抽样得到的终局收益。在这套固定收益上求最佳反应，可以明确检验**该模型**是否达标。即便策略跨多个检查点都过线，证据也只覆盖同一套经验收益和抽象树。MCCFR 原论文证明的是特定采样机制下反事实更新的期望和遗憾界，无法直接替换这里对冻结样本及真实牌局的验证。 [Study 全树模型](../app/services/implementations/full-tree-plan.ts#L148-L187) · [C++ 牌堆与终局收益缓存](../native/gto/src/tree/exact_tree.cpp#L406) · [固定随机种子](../native/gto/src/tree/exact_tree.cpp#L412) · [MCCFR 原论文，第 3 节](https://proceedings.neurips.cc/paper_files/paper/2009/file/00411460f7c92d2124a67ea0f4cb5f85-Paper.pdf)

若要提高早停的可信度，可以对冻结的候选策略用更多独立牌堆种子确认，并用较宽底牌范围和更丰富下注树另做审计。近似最佳反应若只允许一部分合法偏离，最大偏离收益只覆盖这一部分；在样本上拟合 BR 后反复用同一批数据挑检查点，也会引入选择偏差。做离线确认时，将选择停止轮数所用的数据和最终审计数据分开。多个联合底牌复用了同一批随机排列，估算波动时宜以独立种子或整批独立发牌为单位。 [近似最佳反应与 NashConv](https://proceedings.neurips.cc/paper_files/paper/2017/file/3323fe11e9595c09af38fe67567a9394-Paper.pdf) · [自适应反复使用留出集的偏差](https://proceedings.neurips.cc/paper_files/paper/2015/file/bad5f33780c42f2588878a9d07405083-Paper.pdf)

## NL25 30BB 节点复算

沿用首个 limp 后的节点（`preflop_actions=C`、`history_spot=1`），用同一份本地 WASM 独立运行 10、25、50 轮 Vanilla CFR。三次运行使用同一模型，根底池为 2.5 BB，共 860 个节点、4,168 组兼容底牌，每组 32 次发牌样本。 [方案生成](../app/services/implementations/full-tree-plan.ts) · [WASM 求解入口](../app/data/public/full-tree.ts)

| 完成轮数 | 模型 NashConv（BB） |
| ---: | ---: |
| 10 | 0.429851 |
| 25 | 0.191648 |
| 50 | 0.098674 |

若将 0.20 BB 作为试验目标，25 轮这个已测点达标。若目标是 0.10 BB，当前三个已测点只有 50 轮达标。实际首次达标轮数仍需要更密的检查点。三次都是从头求解，数据用于观察同一模型的质量变化，尚未测量早停的净加速或独立发牌下的质量。

## 怎么验证

- **正确性**。在可独立枚举的小型两人博弈，对照 OpenSpiel 或手算 BR。测严格阈值达不到、恰好达标、关闭早停、首个检查点超过最大轮数、数值异常和重复评估。固定轮数比较有无只读检查，两者的最终平均策略和 NashConv 应一致。 [OpenSpiel 的 NashConv 实现](https://github.com/google-deepmind/open_spiel/blob/master/open_spiel/python/algorithms/exploitability.py#L149-L185)
- **实际收益**。沿用 NL25 30BB 首个 limp（`C`、行动点 1）和 50 轮对照，再加入双人翻后、多人翻前和奖金效用节点。记录实际轮数、停止原因、建树和训练耗时、每次 BR 耗时、最终质量及留出结果。测量整次墙钟耗时，求解器少跑的轮数要扣除新增 BR 检查的成本。 [现有 50 轮回归用例](../test/integration/solver/wasm-solver-parity.test.ts#L68-L77)
- **参数校准**。先采集检查点曲线，再挑几档质量目标和检查间隔做成对比较。以达标率、误达标率和端到端耗时决定默认值。若预算内达不到目标，仍返回最后完整检查结果及实际指标，停止原因显示为用尽迭代或时间预算。
