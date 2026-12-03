# 测试目录

从仓库根目录运行 `bun test` 执行全量测试。需要缩小范围时，可以运行整层、单个业务目录或一个文件。

| 目录 | 放什么测试 | 运行命令 |
| --- | --- | --- |
| `unit/` | 牌型、下注树、范围计算、训练逻辑和界面偏好等模块的输入与输出 | `bun run test:unit` |
| `integration/` | 跨模块行为，包括 API 与 SQLite、Worker 与 WASM、离线 GTO 工具和 CLI 子进程 | `bun run test:integration` |
| `ui/` | 服务端渲染的 HTML、路由页面、共享组件、样式、图标和无 JavaScript 导航 | `bun run test:ui` |
| `e2e/` | Chromium 中的页面操作、求解状态、训练流程和跨页面回归 | `bun run test:e2e` |

例如，修改 Study 的范围编辑后，可单独运行对应的页面测试和浏览器场景。

```sh
bun test ./test/ui/study
bun test ./test/e2e/study/ranges.test.ts
```

## 运行环境

- 安装依赖后运行 `bun run build` 生成浏览器求解器。涉及 WASM 或原生 GTO 工具的测试需要相应的 Emscripten SDK、CMake、Ninja 和 C++ 编译环境。读取真实策略库的用例使用 `data/gto-library.sqlite`。
- 运行浏览器测试时，将 `RW_ACCEPTANCE_BROWSER` 和 `RWB_TEST_CHROME` 都设为 Chrome 或 Chromium 的可执行文件路径。前者用于工作台验收，后者启用 Trainer 浏览器回归。

## 新增用例

测试文件使用 `*.test.ts`、`*.test.tsx` 或 `*.test.js`，在相应层内按业务归档。例如，范围的计算规则放在 `unit/`，验证页面渲染结果放在 `ui/`，实际点击和保存范围放在 `e2e/`。

- `fixtures/` 存放跨套件复用的手牌、牌谱和求解样本。离线批处理专用的模拟程序随套件放在 `integration/gto/fixtures/`。
- `support/` 存放通用测试工具。需要定位迁移文件、仓库脚本或子进程工作目录时，使用 `project-root.ts` 导出的 `projectRoot`。
- `e2e/support/` 封装 Chromium 启停、CDP 操作、临时测试服务和页面交互助手。各工作台套件通过 `setupWorkbenchBrowser()` 注册自己的启动和清理逻辑，可以单独运行。
