# 前端工程结构

当前：Remix 3.3.0、Tailwind CSS 4.3.5、TypeScript、Bun 1.3.14。Remix 3 并不是 React Router 或 Remix 2 API。前端规范参考 [Remix 3 文档](https://docs.remix.run/) 和 [Tailwind CSS CLI 文档](https://tailwindcss.com/docs/installation/tailwind-cli)。

## 归属与入口

| 路径 | 职责 |
|---|---|
| app/server.tsx | Bun loopback 进程入口，交给 Remix Router 处理标准 Web Request |
| app/routes.ts、app/router.ts | URL/方法合同、Remix 控制器映射、渲染、静态资源过滤、CSP |
| app/actions/ | SSR 页面、求解与牌谱 API、资产端点 |
| app/ui/ | 原生 Remix 3 TSX 文档和 Study / Practice / Analyze / Tools 页面界面 |
| app/client/ | 原生 Remix 客户端导航及 Play 首页组件，按需 hydration。仅允许该浏览器目录由 Remix 资产服务公开 |
| app/styles/workbench.css | Tailwind 入口，主题、工具类与兼容旧界面几何的 CSS；生成产物不入 Git |
| public/*.js | 保持复杂求解面板、训练、复盘的现有交互；逐模块迁移到原生 Remix 组件。新入口只允许已声明的浏览器模块 |
| src/ | 独立于前端的牌型、策略、SQLite 数据用的配置合同，求解算法未改动 |

Play、Study、Practice、Analyze、Tools 及明确允许的子路由由 Remix 服务端处理，不依赖旧的 hash 才能打开。为了在三个工作区间切换时保留已求解场景和正在进行的训练，当前浏览器桥接采用 History API，侧栏与顶栏都登记真实路径；旧书签 hash 会迁移。浏览器训练和练习记录沿用原有 localStorage 键，SQLite 沿用原表、配置键和版本号。挂起的连贯训练仍只在当前页继续，刷新后可查看持久化的历史，不保证恢复内存牌局。

三街联合求解示例已移到 `app/client/study/flop-study.ts`，通过 Remix 资产服务编译。旧页面兼容入口只桥接这一个相同资产 URL，不再公开旧 `/flop-study.js`；求解与 SQLite 仍留在服务端。

本轮迁移未将所有交互重写成 TSX：保留复杂控制器避免推翻已经核验的求解和训练逻辑。下一阶段按面板逐块替换，优先 Study 决策工具栏、Practice 会话控制器、Analyze 筛选和表格，并在各环节回归当前路径和样式。旧的根静态入口仅供预览衔接和旧数据库兼容性回归；默认运行命令已改为 Remix，原 index.html 不对外路由。

## 常用命令

- bun install --frozen-lockfile：按版本锁安装。
- bun run dev：Tailwind 监听和 Remix 热更新，缺省只监听 127.0.0.1:3150。
- bun run build：编译 Tailwind，检查 TypeScript。
- bun run start：通过构建检查并用 Bun 运行 Remix。
- bun run test：编译样式并执行完整 Bun 测试，包含实际 HTTP、Remix SSR、原生导航结构和旧 SQLite 缓存。

## 顶栏导航

桌面把四项导航整体居中，牌局切换放在左侧，间距 8px；窄屏保留压缩布局。

本机方向键 ↑/↓ 可打开分类并移动到末尾/首项；弹层中用 ↑/↓、Home、End 在链接间移动，Esc 关闭并回到所属分类。Tab 仍遵守浏览器顺序。触屏首点展开、再点关闭；高度不足时仅弹层滚动，最终的帮助入口仍可到达。

窄于 768px 时，牌局切换与本地工具留在第一行，四个主入口独占第二行。菜单从两行导航下方展开，按动态视口高度滚动，不遮住主入口；个人菜单也设高度上限。宽屏 1363 × 936 的主链接定位规则保留。
