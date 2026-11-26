import { routes } from '../../routes.ts'
import type { GradeKind } from './icons.tsx'

export type GuideLink = readonly [label: string, url: string]

export interface GuideSection {
  title: string
  subtitle?: string
  steps: readonly string[]
  links: readonly GuideLink[]
}

export interface GuideHotkeyItem {
  keys: readonly string[]
  action: string
  detail: string
}

export interface GuideGradeItem {
  grade: GradeKind
  label: string
  scoreHint: string
  desc: string
}

export interface GuideConceptItem {
  badge: string
  title: string
  desc: string
}

export interface Guide {
  title: string
  badge: string
  intro: string
  returnLink: GuideLink
  quickLinks: readonly GuideLink[]
  sections: readonly GuideSection[]
  grades?: readonly GuideGradeItem[]
  hotkeys?: readonly GuideHotkeyItem[]
  concepts?: readonly GuideConceptItem[]
}

export const guides = {
  study: {
    title: '研究指南',
    badge: '预计算 GTO 库 + 浏览器 CFR',
    intro: '从一个具体局面开始，读懂每个组合的行动频率与 EV，再将关键节点一键送入训练器反复巩固。',
    returnLink: ['返回策略研究', routes.study.section.href({ section: 'study' })],
    quickLinks: [
      ['策略矩阵', routes.study.section.href({ section: 'study' })],
      ['聚合报告', routes.study.section.href({ section: 'reports' })],
      ['进入训练器', routes.practice.section.href({ section: 'trainer' })],
    ],
    sections: [
      {
        title: '选择局面、读取范围',
        subtitle: '策略矩阵与精确组合',
        steps: [
          '在 Study 选择街道、公共牌和决策节点。等待载入后，先确认动作列与你要比较的节点一致。',
          '点选矩阵里的牌型，查看可用的花色组合和各动作频率。公共牌阻挡的组合不应当计入。',
          '右侧双列检查器同屏展示精确组合、筛选器、行动总览、范围总结与阻断牌效应，无需反复切换选项卡。',
        ],
        links: [['打开策略矩阵', routes.study.section.href({ section: 'study' })]],
      },
      {
        title: '看清数据覆盖与自定义求解',
        subtitle: '聚合报告与 Web Worker CFR',
        steps: [
          '先查看当前解的模型标签：命中预计算库时毫秒级返回精确策略，未命中或自定义节点由浏览器 Web Worker 实时 CFR 求解。',
          '聚合报告支持按花色、成对、连接性与子集筛选翻牌面，快速提炼整体 C-Bet 与过牌频率规律。',
        ],
        links: [['打开局面报告', routes.study.section.href({ section: 'reports' })]],
      },
      {
        title: '把一个发现变成练习',
        subtitle: '从研究无缝衔接到实战训练',
        steps: [
          '在矩阵按「练习这个场景」将当前牌面、筹码深度与行动线直接送入训练器，立即开始专项对抗。',
          '也可在聚合报告查看翻牌面整体频率，并跳转至训练器反复演练薄弱纹理。',
        ],
        links: [
          ['打开训练器', routes.practice.section.href({ section: 'trainer' })],
          ['打开聚合报告', routes.study.section.href({ section: 'reports' })],
        ],
      },
    ],
  },
  practice: {
    title: '训练指南',
    badge: '本地 GTO 决策库 + 浏览器 Web Worker CFR',
    intro: '一站式掌握 GTO 训练器、左侧练习预设管理、5 级评分体系、范围构建器，以及「对局集 · 对局 · Turn」三级复盘工作流。',
    returnLink: ['返回决策训练', routes.practice.section.href({ section: 'trainer' })],
    quickLinks: [
      ['GTO 训练器', routes.practice.section.href({ section: 'trainer' })],
      ['范围构建', routes.practice.section.href({ section: 'range-builder' })],
      ['对局集与对局', routes.practice.section.href({ section: 'sessions' })],
      ['统计数据', routes.practice.section.href({ section: 'stats' })],
    ],
    sections: [
      {
        title: '使用训练器与左侧练习预设栏',
        subtitle: '1–4 桌实战对抗 · 预设全生命周期管理',
        steps: [
          '在训练器左侧边栏可浏览「全部预设 / 我的练习预设 / 系统练习预设」，支持按赛制、仅收藏、关键词以及多选标签下拉框快速筛选。',
          '点击「+ 新建预设」可自定义解算库、筹码深度、起始街、底池类型与双方位置；也可克隆系统预设、编辑或通过 JSON 批量导入导出。',
          '点击任意预设的「开始练习」或牌桌下方「开始训练」即可发牌作答；点击「所有设置」可配置 1–4 桌同屏、牌面纹理、手牌过滤、RNG 骰子、频率输入模式、时间银行与学习模式。',
        ],
        links: [
          ['打开 GTO 训练器', routes.practice.section.href({ section: 'trainer' })],
          ['返回练习中心', routes.practice.section.href({ section: 'play' })],
        ],
      },
      {
        title: '善用 RNG 骰子、频率输入与实时检查器',
        subtitle: '精准掌握混合策略与决策边界',
        steps: [
          '点击牌桌上方黄色 RNG 骰子可开启 0–100 随机数模式：系统按 GTO 各行动的累积频率桶映射本手目标动作，帮助你严格执行混合频率而非盲目纯策略。',
          '在「模式」设置中切换为「频率」输入模式，可为当前手牌手动拖动各行动百分比，直接评估你对混合频率分布的掌握准确度。',
          '作答后右侧实时检查器自动展开 13×13 策略矩阵、双方范围权益对比、阻断牌影响、本次对局集历史与底池赔率；开启「学习模式」可在决策前预览参考策略。',
        ],
        links: [
          ['在训练器中体验', routes.practice.section.href({ section: 'trainer' })],
          ['前往 Equity & ICM 工具', routes.tools.index.href()],
        ],
      },
      {
        title: '给范围里的牌型填写频率',
        subtitle: '范围构建器 (Range Builder)',
        steps: [
          '在范围矩阵中选择画笔动作与频率权重（如 25% / 50% / 100%），点击或拖拽涂抹 169 格起手牌范围，训练完整范围构建能力。',
          '支持简易 / 中级 / 困难三档评分容差，随时撤销、重做或重置；提交后逐格对比 GTO 参考频率并自动记录历史准确率。',
          '点击「练习这个场景」可将当前正在构建的范围节点一键送入训练器进行实战检验。',
        ],
        links: [['打开范围构建器', routes.practice.section.href({ section: 'range-builder' })]],
      },
      {
        title: '沿对局集、对局与 Turn 复盘并追踪统计',
        subtitle: '三层实体互引用 · 长期数据下钻',
        steps: [
          '每次训练自动归档至本机 SQLite：多个 Turn（单步决策）构成一局（对局），多个对局构成一个对局集（Session）。',
          '在「对局集」中可展开预览对局与 Turn 标签、进入对局集详情重命名/筛选；在「全部对局」中可点击「所属对局集」或任意 Turn 芯片互相跳转定位，并一键打开 Study 复盘。',
          '在「统计数据」按赛制追踪累计手数、GTO 均分、最近 100 手得分曲线及 6 种底池类型（SRP / 3bet / 4bet / 5bet / iso / limp），点击任意底池卡片直达对应对局列表。',
        ],
        links: [
          ['打开对局集', routes.practice.section.href({ section: 'sessions' })],
          ['查看全部对局', routes.practice.section.href({ section: 'hands' })],
          ['打开统计数据', routes.practice.section.href({ section: 'stats' })],
        ],
      },
    ],
    grades: [
      {
        grade: 'best',
        label: '最佳移动',
        scoreHint: 'GTO 95% – 100%',
        desc: '选中最高 EV / 最高频率动作，或在 RNG 模式下精确命中骰子对应的频率区间，几乎零 EV 损失。',
      },
      {
        grade: 'correct',
        label: '正确',
        scoreHint: 'GTO 80% – 94%',
        desc: '合理的 GTO 混合分支动作，虽非唯一最高频选项，但 EV 损失极低，实战中完全可接受。',
      },
      {
        grade: 'inaccuracy',
        label: '不准确',
        scoreHint: 'GTO 60% – 79%',
        desc: '存在轻度频率偏差或小幅 EV 流失，建议结合右侧 13×13 矩阵观察同类手牌的下注/过牌边界。',
      },
      {
        grade: 'mistake',
        label: '错误',
        scoreHint: 'GTO 35% – 59%',
        desc: '明显偏离均衡策略并产生可观 EV 损失，系统会将其计入「错误数」，建议重点复盘该底池类型。',
      },
      {
        grade: 'blunder',
        label: '巨大错误',
        scoreHint: 'GTO 0% – 34%',
        desc: '严重漏招（例如在极高 EV 节点误弃或极端反向尺度），建议收藏该对局并按 Shift+S 在 Study 中深挖。',
      },
    ],
    hotkeys: [
      { keys: ['1', '2', '3', '4'], action: '快速执行行动', detail: '依次对应当前聚焦牌桌的第 1 至第 4 个行动按钮（如 Fold / Check / Call / Bet）。' },
      { keys: ['E'], action: '下一手牌', detail: '在当前牌桌立即发出一手新牌（输入法或弹窗打开时自动屏蔽，防止误触）。' },
      { keys: ['R'], action: '重玩当前手牌', detail: '保留当前相同的公共牌、起手牌与初始行动线重新作答，适合验证不同决策分支。' },
      { keys: ['Shift', 'S'], action: '在 Study 学习此场景', detail: '携带当前对局的解算库、筹码深度、牌面与行动线直接跳转 Study 完整策略视图。' },
    ],
    concepts: [
      {
        badge: '层级模型',
        title: '对局集 (Session) ⇄ 对局 (Hand) ⇄ Turn',
        desc: '一次训练过程保存为一个「对局集」，包含若干「对局」，每局由翻前到河牌的多个「Turn」组成；三者在列表中均可互相点击跳转定位。',
      },
      {
        badge: '双引擎求解',
        title: '预计算 GTO 库 + 浏览器 Web Worker CFR',
        desc: '常见标准节点直接命中 14MB 本地预计算 GTO 库；自定义牌面、范围或冷门分支自动在浏览器后台 Web Worker 求解，完全离线本地运行。',
      },
      {
        badge: '数据隔离',
        title: '本地 SQLite 持久化',
        desc: '你的预设、对局集、逐局 Turn 记录、收藏标星与统计曲线全部保存在本地账户隔离存储中，刷新或重启后不丢失。',
      },
    ],
  },
  analyze: {
    title: '牌谱分析指南',
    badge: '本地牌谱导入 · 真实盈亏 + GTO 体检',
    intro: '先用内置示例熟悉回放与筛选，再导入你在外部扑克平台（PokerStars / GGPoker / WPT 等）的真实牌谱历史。',
    returnLink: ['返回手牌分析', routes.analyze.section.href({ section: 'hands' })],
    quickLinks: [
      ['分析手牌', routes.analyze.section.href({ section: 'hands' })],
      ['上传牌谱', routes.analyze.section.href({ section: 'uploads' })],
      ['GTO 报告', routes.analyze.section.href({ section: 'reports' })],
    ],
    sections: [
      {
        title: '导入牌谱并选择分析模型',
        subtitle: '上传批次与范围解析',
        steps: [
          '打开导入面板，载入本地 PokerStars 文本或先用内置可评分示例。不支持的牌谱或局面会标出原因。',
          '如需模型评分，请填写相应街道双方的输入范围。只有符合本地树、范围和可重建条件的决策才评分。',
        ],
        links: [
          ['打开导入记录', routes.analyze.section.href({ section: 'uploads' })],
          ['打开分析手牌', routes.analyze.section.href({ section: 'hands' })],
        ],
      },
      {
        title: '查看原始决策而不是模型改写的路线',
        subtitle: '逐街回放与决策对比',
        steps: [
          '在 Hands 筛选后点击牌号。普通步进按记录展示动作和公共牌；即使翻牌已全下，仍可查看已记录的转牌和河牌。',
          '「上一／下一英雄决策」只跳到实际选择，不把发牌、下盲注或收底池算作决策。原始金额与模型的动作频率、EV 是两套数据。模型结果没覆盖的动作不按零损失处理。',
        ],
        links: [
          ['打开手牌回放入口', routes.analyze.section.href({ section: 'hands' })],
          ['查看模型覆盖', routes.analyze.section.href({ section: 'reports' })],
        ],
      },
      {
        title: '区分实际盈亏和模型损失',
        subtitle: '结果曲线与自定义筛选统计',
        steps: [
          'Results 的实际净额按有结算样本的手牌统计，模型 EV 损失按已评分决策统计；不是全下调整 EV。',
          'Stats 可保存筛选配置并重新应用；换一批牌谱后，样本随当前筛选重新计算。',
        ],
        links: [
          ['打开结果分析', routes.analyze.section.href({ section: 'results' })],
          ['打开统计数据', routes.analyze.section.href({ section: 'stats' })],
        ],
      },
    ],
  },
} as const satisfies Record<string, Guide>

export type GuideGroup = keyof typeof guides
export function isGuideGroup(group: string): group is GuideGroup {
  return Object.hasOwn(guides, group)
}
