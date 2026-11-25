# River Workbench · 本地德州扑克研究台（Remix 3 + Bun）

基于 Remix 3 和 Bun 构建的离线德州扑克学习、训练与复盘工作台。

## 启动

需要 **Bun >= 1.3.14**。运行时仅依赖唯一的 `remix` 包（无额外打包器、无 Tailwind 预编译步骤，所有脚本与 CSS 由 `remix/assets` 按需即时服务）。前端与路由分层详见 [前端工程结构](docs/FRONTEND.md) 与 [AGENTS.md](AGENTS.md)。

```sh
bun install
bun run start
```

打开 [http://127.0.0.1:3150](http://127.0.0.1:3150)。服务默认仅监听本机回环地址 `127.0.0.1`。

- 开发监听：`bun run dev`
- 指定端口：`bun run start --port 3151` 或设置 `PORT` 环境变量
- 指定求解缓存库：设置 `GTO_DB` 环境变量指定 SQLite 路径

## Remix 3 架构亮点

- **Web API 与单一路由契约**：`server.ts` 仅负责将 `Bun.serve` 请求交给 `router.fetch(request)`；`app/routes.ts` 统一声明所有页面、表单与 API 路由，前后端共享类型安全的 `href()` 生成器。
- **路由归属与控制器对齐**：根级路由归属 `app/actions/controller.tsx`，子路由树（`study`、`practice`、`analyze`、`tools`、`api`）各自归属 `app/actions/<route>/controller.tsx`（或 `.ts`），`bun run doctor --strict` 零警告通过。
- **显式浏览器安全边界（`app/**/public/**`）**：仅 `app/routes.ts` 与各目录就近的 `public/` 子目录可被浏览器访问；CFR 求解器与 SQLite 缓存位于服务端边界内，物理阻断源码泄露。
- **零构建原生 CSS 级联层**：样式通过 `@layer theme, base, components, rmx, utilities` 组织，在生产模式下自动启用最小化与内容指纹长效缓存（`immutable`）。
- **渐进增强（Progressive Enhancement）**：导航链接与 `/tools` 摊牌权益、ICM 表单均支持无 JavaScript 原生服务端请求与响应，启用 JavaScript 时平滑增强为本页无刷新交互。
- **第一方安全与上下文中间件**：内置 `remix/middleware/cop` 跨源请求拦截、`remix/middleware/csp` 请求级随机 Nonce 注入，以及基于 `createContextKey` 的可替换 SQLite 缓存上下文（便于隔离测试与优雅关停）。

## 已实现功能

- **Study：** 默认进入 100 BB Cash 学习场景。可选翻前、翻牌、转牌、河牌；主区分策略、范围、分解、报告；右区含概览、牌桌、权益与组合表。支持单尺寸河牌（含节点锁）、多尺寸河牌（0–3 次加注与单组合锁）、转河联合求解（含真实阻断发牌与联合范围后验追踪）以及内置三街联合求解教学示例。
- **Practice：** 支持独立节点抽题训练、Range Builder 范围频率对照、训练预设存取、训练记录筛选导出，以及基于转河联合树的连贯对局训练（固定相容底牌组合、对手按均衡频率行动、按阻断真实发牌）。
- **Analyze：** 本地导入或粘贴英文 PokerStars 现金桌牌谱，支持仅解析或按河牌 / 转河联合 CFR 模型评分；提供精确英雄行动线筛选、手牌逐街回放、实际盈亏与模型 EV 损失对比、复盘标记与笔记、通用筛选链接分享及 CSV 导出。
- **Tools：** 双方固定底牌的摊牌权益（三张以上公共牌精确枚举，更早街固定种子抽样）与 2–12 人 ICM 奖金权益计算，支持无 JS 原生表单提交与前端增强。

## 核验与诊断

```sh
bun run doctor --strict
bun run routes
bun run typecheck
bun test
```

缓存管理与基准测试：

```sh
bun run cache:stats
bun run cache:trim --db ./research.sqlite --max-bytes 0
bun run solver:bench river 2
```
