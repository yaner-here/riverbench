# 前端验收台账

**本地证据基线：2026-11-24，构建通过，194 项测试。** 测试总数只是回归记录，不代表功能、数值或像素全覆盖。本页只记录浏览器实测、重测步骤与具体缺口。

## 复测条件

- 桌面使用 1363 × 936 CSS px；窄屏复测用实际内宽 340 CSS px（可用浏览器缩放模拟 CSS 断点，不等同于移动设备）。记录浏览器、主题、语言、DPR、视口与滚动位置，测量一律为视口左上角原点的 `(x,y,w,h)`，取整。
- 在同一工作区使用运行中的 Bun 本地预览 `http://127.0.0.1:4173/`。按表的路径，等页面和交互岛渲染完毕再操作。训练用自建预设和偶然发出的测试牌；分析只用「载入可评分示例」。
- 核对可操作、焦点、空态、横向溢出及跨页恢复。窄屏允许明确的局部滚动，页级 `scrollWidth` 应等于 `clientWidth`。追加记录时分别填写「本地操作／实测结果／缺口」，无证据填待验。

## 页面与代表性操作

| 区域 / 本地入口 | 本地可重复的已验操作 | 像素证据与剩余缺口 |
| --- | --- | --- |
| 顶栏 / 全站 | Study 入口按 ↓、End、Esc，依次进入首项、末项并还焦；340 宽时同样能滚到短屏菜单末项，四入口独占第二排；Study 的 Enter 直达策略页，↑ 仍聚焦 Guide；Analyze 点击与 Enter 进入 Hands，↓ 展开后聚焦 Hands；340 宽单独点 Analyze 箭头聚焦 Hands，Esc 还焦到箭头，桌面指针模式箭头隐藏 | 见 [导航](FRONTEND.md) |
| Play / `/play` | 本地练习入口 | 直达训练器或打开手牌复盘 |
| 个人菜单 / 全站 | 本地个人菜单进入外观、改预览及恢复；仅当前浏览器保存预览 | 见 [设置走查](SETTINGS-WALKTHROUGH.md) |
| Study / `/study/study` | 点 AKs；右侧「筛选」可键盘操作、保焦，阻断牌单独切换；340 宽选最右侧 A2s，再点查看组合，焦点进入详情并露在顶栏下方 | 340 宽页级无横溢，矩阵自身滚动；本地右栏视图 (798,92,274,28)、动作区域 (798,167,544,187)；手牌详情组选中「摘要」有效，窄屏说明仍在矩阵上方。见 [Study 走查](STUDY-MATRIX-WALKTHROUGH.md) |
| Study Reports / `/study/reports` | 切图表，输入不存在的牌面，出现无匹配；清除后恢复图表 | |
| Study Plans / `/study/plans` | 添加测试条目 → 待完成 → 勾选，清空当前筛选结果 → 刷新 → 已完成，勾选仍在 | 未复制课程，部分分类无本地课； |
| Study Coaching / `/study/coaching` | 搜索 CFR 从 3 篇缩到 1 篇；切「即将开展」显示暂无本地排期 | 340 宽复测 CFR 搜索命中 1 / 3 且页面无横溢； |
| Study Spot / `/study/spot` | 展开说明 → 在研究中打开，进入 `/study/study` | 本地题目状态与窄屏待验 |
| Practice 训练总览 / `/practice/play` | 顶栏点击→首页；刷新保留六卡；↓ 打开菜单，Enter 进 Trainer，再后退回首页；340 CSS px 下六卡单列且无页面横溢 | 1363×936 框：卡 x23/462/900，y476/579，每张 425×89；图像为原创，分布只用本地数据，不提供 EV Score |
| Practice Trainer / `/practice/trainer`、`/practice/connected` | 空闲页点「抽一题」出现手牌；340 宽按钮在空牌桌前且无整页横溢；连贯设置切换 Display 后 Esc 关闭并还焦 | 见 [Trainer 走查](TRAINER-WALKTHROUGH.md) |
| Practice Range Builder / `/practice/range` | 点 AA → 撤销 / 重做；Hint 展示本机组合权重频率并标注模型；Table 在翻前不提前揭牌；Tools 可清除当前牌型并撤销（专项测试） | |
| Practice Sessions / `/practice/sessions` | 用本机测试预设作答 → 展开该轮 → 「回看此决策」进入 Hands，保留原预设 | |
| Practice Stats / `/practice/stats` | 从所有街道切换翻前，轮数和决策数重算，CFR 和启发式分列 | 日期组合和窄屏待浏览器补验；不仿造 EV Score 或 Format |
| Practice Drills / `/practice/drills` | 新建并保存本机测试预设，点「使用」启动训练 | |
| Practice Hands / `/practice/hands` | 可通过 Sessions 跳到同一决策；历史表内按 Enter 回看聚焦标题，「返回手牌列表」还焦到同一行 | 340 宽呈卡片、无嵌套横滚，回看按钮高 44px，返回还焦到同一手； |
| Analyze Hands / `/analyze/hands` | 载入合成样例，搜索无效牌号，验证零匹配；只移除该标签，列表恢复且原英雄动作筛选仍在；同一合成手牌跳到河牌，标记待复盘后仍留在第 9 步 | 列密度/固定待验。340 宽筛选在按钮下展开，关闭还焦且页级无横溢 |
| Analyze Stats / `/analyze/stats` | 无导入时空态可用；加载合成示例后点 IP / SRP 分组，进入含对应手牌的列表 | 340 宽复测筛选正常且关闭还焦。通用链接可恢复未求解条件、不覆盖本地已存筛选，剪贴板不可写时提供可复制文本；成功导入仍保留条件。保存重跑与下钻返回待复测 |
| Analyze Results / `/analyze/results` | 同一合成示例分别得到实际净额 6 BB、模型损失 0 BB，独立切换 | 不能将零损失解读为零输赢。 |
| Analyze GTO Reports / `/analyze/reports` | 本机合成样例河牌可评分，翻前未覆盖；视图用方向键切换 | 无独立数据的街道明确未覆盖，不补零； |
| Analyze Uploads / `/analyze/uploads` | 本地点击打开、Esc 关闭，可见导入记录与已分析批次分区 | 本地桌面抽屉外框 (903,16,444,904)。空白不生成批次；非空坏格式有明示原因，原合成批次仍能查看，列表另记无有效手牌。权限分支及窄屏需补验 |
| Guides / `/study/guide`、`/practice/guide`、`/analyze/guide` | 三个独立原创本地 Guide 均通过路由测试；训练指南实测跳转 Trainer、浏览器后退与刷新恢复 | |

本表新增记录时附上版本、日期、路径、视口、合成数据、本地操作及结果。

Study、Practice、Analyze 的 Guide 已有本地原创路线说明。桌面与手机共用语义化文档，直接访问、刷新时由对应路径呈现同一份正文；返回按钮和任务内链接明确指向实际工作区。
