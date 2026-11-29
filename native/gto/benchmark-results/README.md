# 复现 GTO Solver 的准确性与速度测试

打开 gto-solver-test-report.html 可按街和算法浏览结果，all-cases.csv 包含全部 434 项。runs.json 保留每题三次原始时间、策略输出 SHA-256、EV 与 BR。three-way-odd-chip 的根底池元数据按手算勘误改为 31，测试输出、时间和阈值均未变。fixed-budget.json、retries.json 与 near-cap.json 分别记录相同迭代数对照、未达标组合加轮以及原预算边界的补测。independent.json 是加权长线全策略的分数复算结果。

在交付包所在目录解压后，于 Linux x86-64 运行以下命令。需要 Python 3.10+、GCC 的静态 C++17 工具链、GNU Make。每个脚本从当前目录读取 riverbench，结果写入独立工作目录。

```sh
mkdir rerun && cd rerun
ln -s ../riverbench riverbench
cp riverbench/benchmark-results/*.py .
cp riverbench/benchmark-results/*-summary.txt .
python3 prepare_timing.py riverbench
python3 benchmark.py
python3 fixed_budget.py
python3 retries.py
python3 near_cap.py
python3 independent.py
python3 render_report.py
python3 verify_release.py riverbench
```

原始计时采用提交 03894e8 的交付二进制，verify_release.py 可对任一构建逐项核验 434 个策略输出。如需对比交付时的摘要，在 bench 工作目录使用包中保留的原始 runs.json 执行 verify_release.py。不同机器的计时会变化。

在项目根目录运行 `make native-test` 复现原生断言，`make test` 再运行黑盒与 Study HTTP 检查。tests/MATH_CASES.md 逐项列出适用于原生回归的精度门槛，报告中列出跨算法测试的统一对拍口径。两套测试的迭代预算和精度门槛不同。

另外的六人桌逐手验收可运行 `make build/river-all-combos`、`build/river-all-combos --csv hands.csv`。six-max-1081-hands.csv 保存此次输出。combo-audit 中可用独立输入和分数模型复核全部手牌：

```sh
cd benchmark-results/combo-audit
python3 derive.py
../../bin/linux-x86_64/river-gto compact six.gto --iterations 256 > free.json
python3 verify_cli.py free.json
```
