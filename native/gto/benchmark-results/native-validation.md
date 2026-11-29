# C++ 数学用例的独立验收

验收在独立的源代码副本中完成。使用 Linux x86_64、GCC 14.2 和 GNU Make。本次核对的提交为 ba4704f 和 3776fb3。原题库的 118 个不同局面与 98 个不同回放分别对应 216 个文件。

| 验收项目 | 结果与依据 |
|---|---|
| 纯 C++ 入口 | `make -j3 native-test` 编译并执行两套测试。原有公开 API 49/49 通过，数学用例 118/118 通过。将会立刻报错的假 python/python3 放在 PATH 首位，结果仍通过。 |
| 综合入口 | 移除观测插桩、恢复未修改产品代码后，另跑 `make -j3 test` 全过，包括原生 49+118、29 个 CLI 固定检查、60 局×双引擎随机比较、6 次独立 BR 枚举、84+7+7 条行动线和 Study HTTP。综合入口同时运行历史 Python 集成测试。 |
| 逐题执行与文件覆盖 | 比对答案册 ID 和 `river-math-cases --list`，集合完全相同。逐个运行 `--root PROJECT --case ID` 并观察实际打开的 GTO 文件，每次只打开该题的快照和指定回放，全部 118 次退出码为 0。 |
| 实际 C++ API 调用 | 在独立副本的公开 `solve`、`replay` 函数入口写旁路日志。118 个局面各有一次按原范围及原锁的求解，98 个带牌谱的局面各回放一次；7 份证书另有 7 次全锁求值和 16 次单座解锁求最佳响应。合计 141 次 `solve`、98 次 `replay`。 |
| 运行期依赖 | 在新进程中通过 seccomp 拒绝后续 `execve`、`execveat`，并置空可执行程序的 PATH，再逐题执行数学测试，118/118 通过。对照实验尝试启动 `/bin/true` 确实被内核以 EPERM 拒绝。数学套件不需要启动 Python、shell 或 solver CLI。 |
| 数据与实现的负向实验 | 下表 10 个逐项实验全部得到预期的非零退出码；每次实验后恢复原样。未知题号同样返回非零。原仓库不含这些注入。 |
| CTest | 静态核对 CMake 3.16 构建文件、原生测试目标链接、配置专用目标路径、CTest 的 `TEST_INCLUDE_FILES`、查询 `--list` 和 118 次 `--case` 注册逻辑。对这些参数的 118 次原生执行已实测。环境未安装 cmake/ctest，检查了系统与预装运行时、缓存、本地包和可执行文件；本次未实跑 CMake 配置或 CTest 调度。 |
| 浮点语义 | 整数、分数从提交的答案册读取，有限轮 CFR 按题型收敛容差判断。锁定证书及单座解除锁定的基准采用 1e-8 筹码的绝对容差。 |

首次执行新套件为 117/118。三人平分奇数筹码题有 30 筹码座位投入和 1 筹码外部死钱，原答案册误将底池写为 30。测试明确报告 `three-way-odd-chip -- snapshot pot actual 31, expected 30`。生成器修复并重建答案册后，该题期望底池为 31，逐座收益仍为 [1,0,0]。套件随后全部通过。

| 在独立副本中故意注入的错误 | 原生 runner 的失败诊断摘录 |
|---|---|
| 改三人河牌 seat 0 的 EV | `three-way-river -- net EV seat 0 actual 20, expected 113` |
| 改同一题 seat 1 的 BR | `three-way-river -- BR seat 1 actual -10, expected 1003` |
| 改八人门槛题抓诈唬的跟注 EV | `above -- AdQd call conditional EV actual 2.8, expected 2000` |
| 改预期根底池 | `2p-flop-A -- snapshot pot actual 36, expected 2000` |
| 将回放第 0 步换为错误行动座位 | `2p-preflop-A -- replay step 0 actual play 1 raise_to 6, expected play 0 raise_to 6` |
| 改阻挡牌归一化后的发牌概率 | `weighted-blocker -- root reach AsAh actual 0.2, expected 0.75` |
| 改 3-bet 局面 AA 的根跟注率 | `2p-weighted-3bet -- AsAh call probability actual 0.99998480058366, expected 0` |
| 改已认证策略下的根弃牌 EV | `seven-handed-cold-four-bet -- JsJd fold conditional EV actual -100, expected 777` |
| 改证书中解锁后的单座 BR | `eight-handed-short-stack-side-pot -- unlocked certificate BR seat 5 actual -52.666666666667, expected 123` |
| 保持全部输入和答案不动，故意令原生 replay 返回底池加 1 | `2p-preflop-A -- replay pot actual 9, expected 8`；恢复正常产品后同例通过。 |

正向全量复验命令（项目根目录）：

```sh
make -j3 native-test
./build/river-math-cases --root . --list
./build/river-math-cases --root . --case three-way-odd-chip
```

本次独立复核的测试主体 SHA-256 为 `21bb98d679f2ad64059c8f71593141c8ccd7ba10adb4db2f8fd8c38a13d5b11b`，修正后 answers.json 的 SHA-256 为 `d53d36d63975477420645f6d68283516be5f929b2ad7966b9c41d403a2f8fcef`。临时追踪记录与逐题清单保存在同目录的 `native-audit/` 下。
