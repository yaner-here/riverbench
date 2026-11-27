# 独立 GTO 求解架构与数据路线

项目将 GTO 能力清晰划分为三层，不掺杂 Sigmoid 启发式伪策略或重复求解目录：

1. **离线原生 C++17 多线程重型求解器（`native/gto/`）**
   - 唯一原生引擎 `river-gto`，提供三大后端：
     - `solve`：完整扩展式博弈树同步多线程精确 CFR / CFR+ / DCFR（支持多人底池、边池、抽水、ICM、PKO）。
     - `compact`：双人翻后（Flop / Turn / River）公共树精确求解器（支持 NLHE / PLO4 / PLO5、`--float` 半精度内存优化、`--compress-runouts` 花色同构无损压缩）。
     - `sample`：确定性多线程外部采样 MCCFR（支持 $S_4$ 花色同构归并 `--canonical` 与多街手牌/牌面分桶 `--buckets`）。
   - 配套 `native/gto/tools/` 离线批处理、公共状态回放校验（`replay`）、跨街贝叶斯后验投影（`posterior.ts`）及打包工具（`pack-library.ts`、`solve-19-scenarios.ts`），产出 `exports/gto-results/` 并由 `scripts/build-gto-db.ts` 校验 SHA-256 后写入只读 `data/gto-library.sqlite`。

2. **浏览器端实时 Web Worker CFR+ 引擎（`app/data/public/browser-cfr.ts`）**
   - 运行在 `'self'` 同源 Web Worker（`cfr-worker.ts`）中的时间分片双人扩展式 CFR+ 求解器，支持进度回调、中止信号、根节点手牌频率锁定（Nodelocking）、多人底池权益折算与阻断牌效应计算。
   - 支撑前端 **Study**（自定义 AI / 节点锁 / 未命中回退）、**Practice**（Trainer 实时出题与 Range Builder 评分）及 **Analyze**（导入牌谱逐手实时 CFR 复盘评分），服务端零动态算力开销。

3. **小规模无抽象精确 JS 参考求解器（`app/data/`）**
   - `solver-tree.js`（配合 `river-tree.js`、`omaha-river.js`）：通用双人多尺寸/多加注河牌精确 CFR，支持组合级节点锁及 PLO4 / PLO5 限底池离线河牌求解（`bun scripts/solve-offline-river.ts`）。
   - `solver-turn.js`（配合 `public-cfr.js`、`turn-tree.js`、`turn-posterior.js`）：转河两街联合精确公共树 CFR（真实 44 张河牌机会节点、配对阻断权重与跨街联合后验）。
   - `solver-flop.js`（配合 `flop-tree.js`、`flop-chance.js`）：窄范围（每方 ≤16 明确组合）翻转河三街联合精确公共树 CFR 原型，用于纯策略枚举对拍与本地基准测试。

## 本地基准测试

使用 `bun run solver:bench river 3`、`bun run solver:bench turn 3` 或 `bun run solver:bench flop-expanded 3` 测量固定合成牌局在本机的求解耗时、峰值 RSS、节点规模与模型内 NashConv / OOP EV（BB）。
