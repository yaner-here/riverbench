# 独立 GTO 求解架构与数据路线

项目将 GTO 能力清晰划分为三层，不掺杂 Sigmoid 启发式伪策略或重复求解目录：

1. **离线原生 C++17 多线程重型求解器（`native/gto/`）**
   - 唯一原生引擎 `river-gto`，提供三大后端：
     - `solve`：完整扩展式博弈树同步多线程精确 CFR / CFR+ / DCFR（支持多人底池、边池、抽水、ICM、PKO）。
     - `compact`：双人翻后（Flop / Turn / River）公共树精确求解器（支持 NLHE / PLO4 / PLO5、`--float` 半精度内存优化、`--compress-runouts` 花色同构无损压缩）。
     - `sample`：确定性多线程外部采样 MCCFR（支持 $S_4$ 花色同构归并 `--canonical` 与多街手牌/牌面分桶 `--buckets`）。
   - 配套 `scripts/gto/` 离线批处理、公共状态回放校验（`replay`）、跨街贝叶斯后验投影（`posterior.ts`）及结果生成和转换工具（`solve-19-scenarios.ts`、`convert-native-output.ts`），产出 `exports/gto-results/` 并由 `scripts/build-gto-db.ts` 校验 SHA-256 后写入只读 `data/gto-library.sqlite`。

2. **浏览器 Web Worker（`app/data/public/browser-cfr.ts`）**
   - `cfr-worker.ts` 加载 `native/gto` 编译的 `river-gto.wasm`，分片执行 CFR+ 或 compact DCFR，支持进度、中止、根节点锁和阻断牌统计。
   - Study、Practice 和 Analyze 共用这份二进制。Study 提供极速单街与双人转河精确模式。宽范围在浏览器侧会抽样代表组合，精确模式对所纳入组合枚举合法河牌和后续下注。
   - Study 策略矩阵遇到离线库未覆盖的 NLHE 现金桌翻前决策时，可对 3–4 名仍在底池内的玩家启动独立 Worker。原生回放校验行动和筹码，范围按可用的离线祖先策略更新，并在页面标明模板范围与均匀范围。多人 MCCFR 使用简化的翻后树。当其余玩家都已全下时，直接采样比较弃牌和跟注 EV。
   - 实时矩阵要求两个独立种子。至少 95% 的估计范围权重须来自两轮中各有至少 5 次评估发牌的牌型。至少 85% 的范围权重须满足逐手行动频率差不超过 25 个百分点。总行动频率差上限为 5 个百分点，按策略与范围加权的行动 EV 差上限为 0.5 bb 或底池的 5%（取较高者）。通过时仅展示稳定牌型。达到 18 秒上限或质量不足时继续展示行动预览。

3. **Bun 精确求解适配器（`app/data/reference/`）**
   - 双人河牌 API 和离线任务通过同一 WASM 二进制求解 NLHE、PLO4 和 PLO5。离线输出归档原始结果、WASM 和适配器的 SHA-256，以便复查 NashConv。
   - 转河与窄范围翻转河同样在 WASM 执行精确 CFR。适配器构造现有 API 的下注树、发牌概率和后验数据，保留既有节点 ID、输入限制及响应格式。

使用 `bun run wasm:build` 重新生成 `app/data/public/river-gto.wasm`。常规启动使用仓库内的产物。

## 本地基准测试

使用 `bun run solver:bench river 3`、`bun run solver:bench turn 3` 或 `bun run solver:bench flop-expanded 3` 测量固定合成牌局在本机的求解耗时、峰值 RSS、节点规模与模型内 NashConv / OOP EV（BB）。
