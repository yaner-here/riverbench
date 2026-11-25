# 前端与全栈工程结构（Remix 3 + Bun）

当前栈：**Remix 3.3.0**、**TypeScript**、**Bun**，零外部构建步骤。前端与服务端规范遵循官方 Remix 3 Starter 约定（详见 `node_modules/remix/INDEX.md`）。

## 归属与入口

| 路径 | 职责 |
|---|---|
| `server.ts` | Bun 回环进程入口（`127.0.0.1`），桥接 `router.fetch(request)` 并负责 `SIGINT`/`SIGTERM` 优雅释放 |
| `remix.json` | Remix CLI 与 `app/assets.ts` 共享的资产访问边界及 `doctor.strict` 配置 |
| `app/routes.ts` | 前后端共享的路由与方法契约，提供类型安全的 `routes.*.href()` |
| `app/router.ts` | 中间件管线（`securityHeaders`、`staticFiles`、`cop`、`csp`、`solveCache`、`render`）及控制器映射 |
| `app/assets.ts` | 基于 `createAssetServer` 的按需 TS/TSX/CSS 编译、模块预加载（`modulepreload`）与生产环境内容指纹 |
| `app/actions/` | 根控制器 `controller.tsx`、文档壳 `document.tsx` 及按子路由拆分的 `study/`、`practice/`、`analyze/`、`tools/`、`api/` |
| `app/**/public/` | 显式浏览器可达源码边界（含 `entry.ts`、工作区协调器、各业务面板控制器及原生 `@layer` 样式） |
| `app/data/` | 独立于 UI 的牌型规则、CFR 求解器、牌谱解析与 `bun:sqlite` 缓存（浏览器复用的纯函数置于 `app/data/public/`） |
| `public/` | 仅存放原样返回的静态文件（如 `favicon.svg`） |

## 常用命令（统一使用 Bun）

- `bun install`：安装依赖。
- `bun run dev`：Bun 监听服务端文件变化并开启 `remix/assets` 源码监听。
- `bun run start`：以 `NODE_ENV=production` 直接启动生产服务（自动启用代码压缩与指纹缓存，无需预构建）。
- `bun run typecheck`：运行 `tsc --noEmit` 全工程严格类型检查。
- `bun run doctor` / `bun run routes` / `bun run assets`：执行 Remix 工程规范、路由所有权与公开资产边界检查。
- `bun test`：执行全量单元、路由器、SSR、CSS、渐进增强表单与真实 HTTP 回环集成测试。
