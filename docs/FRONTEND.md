# RiverBench 前端工程结构

RiverBench 使用 Remix 3、TypeScript 和 Bun。访问页面时，`app/routes.ts` 匹配 URL 和 HTTP 方法，`app/router.ts` 将请求交给对应控制器。`app/shell/render-page.tsx` 准备会话与资源 URL，`document.tsx` 选择页面并输出 HTML。浏览器从 `app/shell/public/entry.ts` 启动 Remix，再加载页面所声明的 `clientEntry`。

## 按修改目标找文件

| 修改目标 | 所在目录 |
| --- | --- |
| 增加 URL 或 API | 在 `app/routes.ts` 定义契约，在 `app/actions/<路由组>/` 实现请求处理。服务实例由 `app/router.ts` 注入 |
| 修改页面布局与交互 | 从 `app/features/<功能>/public/page.tsx` 进入，页面负责组合面板与协调状态 |
| 修改 Study 的行动线、范围或解算设置 | `app/features/study/public/spot/`、`ranges/`、`solver/`。矩阵在 `strategy/`，奥马哈界面在 `omaha/` |
| 修改 Practice 的训练器、预设或历史记录 | `app/features/practice/public/trainer/`、`drills/`、`hands/`、`sessions/`。发牌、下注、评分在 `trainer/engine/` |
| 修改 Analyze 的筛选、导出或回放 | `app/features/analyze/public/filters/`、`hands/export-csv.ts`、`replay/`。报告在 `reports/`，行动线分析在 `decision-profile/` |
| 修改首页、练习入口、登录或用户设置 | `app/features/` 下的 `dashboard/`、`play/`、`auth/` 和 `user/` |
| 修改多页共用的导航、牌桌、快捷键或翻译 | `app/ui/public/` 下的 `navigation/`、`poker/`、`preferences/` 和 `i18n/` |
| 修改扑克牌规则、Worker 或 WASM 客户端 | `app/data/public/`。这些模块供浏览器和服务端共同使用 |
| 修改服务端工作流、存储或缓存 | `app/services/`、`app/data/storage/` 和 `app/data/solve-cache.ts` |

例如要改 Analyze 的 CSV，直接编辑 `hands/export-csv.ts`。要改「哪些手牌被导出」，先看 `filters/filter-state.ts` 生成的过滤参数，再沿页面使用的 API 查到服务端。

## 模块与资源边界

- 页面专用的组件、文案和数据转换放在对应功能的子目录。跨页面复用的展示组件属于 `app/ui/`。界面无关的牌型、范围和求解规则由 `app/data/` 管理。
- 前端模块通过 `app/routes.ts` 生成请求 URL。服务端控制器调用服务接口，存储实现和会话校验留在服务端。
- Remix 将 `app/**/public/**` 下的源码及共享路由契约暴露给浏览器。`app/assets.ts` 管理脚本、样式、Worker 和 WASM 的开发路径及生产指纹。根目录 `public/` 存放字体、图标等静态资源。
- 全局 CSS 的入口是 `app/ui/public/styles/workbench.css`。Tailwind 的扫描配置在 `app/ui/styles/tailwind.input.css`，添加工具类后运行 `bun run css:build`。

## 复用 UI

- `app/ui/public/controls/` 提供受控单选组 `SegmentedControl` 和原生弹窗标题栏 `DialogHeader`。单选组通过 `value`、`onChange` 接入页面状态，可直接传值、传「值 + 标签」选项，或用 `renderLabel` 自定义选项内容。弹窗可用 `onDismiss` 接入离开确认。
- `app/ui/public/display/metric-card.tsx` 的 `MetricCard` 接收标签、数值内容和可选说明。单位、精度、加载及缺失值由页面决定。
- `app/ui/public/poker/` 的 `GradeDistributionBar` 通过 `percent(grade)` 接收各等级的百分比，详细图例可组合 `GradeDistributionLegend`。`HandMatrix` 负责 169 格的顺序和布局，`renderCell` 决定每格的内容和交互。
- 分析筛选浮层、标签选色器位于 `features/analyze/public/`。练习记录导航和手牌表格单元位于 `features/practice/public/`。

## 验证

安装依赖后，运行 `bun run typecheck` 和 `bun run doctor --strict` 检查类型和 Remix 工程约定。`bun run routes` 可核对 URL 与控制器的对应关系，`bun run assets` 可查看资源映射。

启用 Emscripten SDK 后，运行 `bun run build` 构建 WASM，再用 `bun test` 运行回归。将 `RW_ACCEPTANCE_BROWSER` 和 `RWB_TEST_CHROME` 指向 Chromium 或 Chrome 的可执行文件，可启用两个真实浏览器测试套件。
