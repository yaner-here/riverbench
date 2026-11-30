# TexasSolver 河牌参考数据

[标准答案目录](../answers/README.md)中，`hand-16.json.gz` 至 `hand-20.json.gz` 保存五局各自的 TexasSolver 导出。参考来自单线程 DCFR 10,001 轮。[上游源码提交](https://github.com/bupticybee/TexasSolver/tree/02c8021ee1307c18aa1e76b772c6ae1451601bc6)

在工程根目录执行 `python3 tests/external/texassolver/bench.py build/river-gto --case 16 --json` 可离线验证单局。

外部可执行程序与牌力词典由上游提供。以下是本轮在 Linux 采用的编译方式（GCC 14.2，无需 Qt 或 Rust）。从上述提交解压后，在上游源码根目录执行：

```bash
mkdir -p build-reference/objects
sources=(src/*.cpp src/{compairer,nodes,ranges,runtime,solver,tools,trainable}/*.cpp ext/fmt/src/format.cc)
for source in "${sources[@]}"; do
    g++ -O2 -std=c++17 -DNDEBUG -fopenmp -Iinclude -Iext/fmt/include -c "$source" \
        -o "build-reference/objects/$(basename "$source").o" || exit 1
done
ar rcs build-reference/libtexas.a build-reference/objects/*.o
g++ -fopenmp build-reference/objects/console.cpp.o build-reference/libtexas.a -o build-reference/console_solver
```

回到 RiverBench 根目录后，可重新导出五份答案。加上 `--case 16` 可只导出指定的一局。

```bash
python3 tests/external/texassolver/bench.py build/river-gto --export-only \
    --refresh /path/to/TexasSolver/build-reference/console_solver \
    --resources /path/to/TexasSolver/resources
```
