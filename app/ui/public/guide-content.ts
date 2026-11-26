import { routes } from '../../routes.ts'

type GuideLink = readonly [label: string, url: string]
type GuideSection = { title: string; steps: readonly string[]; links: readonly GuideLink[] }
type Guide = { title: string; intro: string; returnLink: GuideLink; sections: readonly GuideSection[] }

export const guides = {
  study: {
    title: '研究指南',
    intro: '从一个具体局面开始，读懂每个组合的行动频率，再决定下一步研究什么。',
    returnLink: ['返回策略研究', routes.study.section.href({ section: 'study' })],
    sections: [
      {
        title: '选择局面、读取范围',
        steps: [
          '在 Study 选择街道、公共牌和决策节点。等待载入后，先确认动作列与你要比较的节点一致。',
          '点选矩阵里的牌型，查看可用的花色组合和各动作频率。公共牌阻挡的组合不应当计入。',
          '在窄屏可单独横滚矩阵。需要看明细时，用所选牌型的组合跳转。',
        ],
        links: [['打开策略矩阵', routes.study.section.href({ section: 'study' })]],
      },
      {
        title: '看清数据覆盖',
        steps: [
          '先查看当前解的模型标签。部分前街局面只有近似范围，只有支持的树才有独立求解结果。',
          '报告按本机在当前街道、节点下访问过的记录展示，不能当成全牌面的加权报告。',
        ],
        links: [['打开局面报告', routes.study.section.href({ section: 'reports' })]],
      },
      {
        title: '把一个发现变成练习',
        steps: [
          '在矩阵按「练此节点」把当前局面送入训练；不受支持的解不会显示为可练题目。',
          '也可在聚合报告查看翻牌面整体频率，并跳转至训练器反复演练。',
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
    intro: '从训练一项真实决策开始，再用本机记录复盘，不需要登录第三方账号。',
    returnLink: ['返回决策训练', routes.practice.section.href({ section: 'trainer' })],
    sections: [
      {
        title: '抽题、作答和看反馈',
        steps: [
          '选择街道与支持的决策节点，点击「抽一题」，然后选择动作。',
          '反馈设置可选择作答后立即查看或之后查看。若题目使用近似模型，不把结果当成精确解。',
          '沿同手牌切换下一街的独立训练，不等于推演对手动作和底池；只有支持的连贯模式会保存真实决策路径。',
        ],
        links: [
          ['打开 Trainer', routes.practice.section.href({ section: 'trainer' })],
          ['在 Trainer 左侧栏管理预设', routes.practice.section.href({ section: 'trainer' })],
        ],
      },
      {
        title: '给范围里的牌型填写频率',
        steps: [
          '在范围矩阵对可到达牌型填写动作频率；当前支持两个动作，两者相加为 100%。',
          '可撤销、重做或重置。只与当前节点的本机参考对照。',
        ],
        links: [['打开 Range Builder', routes.practice.section.href({ section: 'range' })]],
      },
      {
        title: '沿训练历史回到一次决策',
        steps: [
          '在 Sessions 找到对应轮次，展开并点「回看此决策」；也可在 Hands 直接筛选训练手牌。',
          'Stats 把 CFR 损失与启发式差值分别汇总。先看有效决策数，再比较均值。',
        ],
        links: [
          ['打开对局集', routes.practice.section.href({ section: 'sessions' })],
          ['打开训练统计', routes.practice.section.href({ section: 'stats' })],
        ],
      },
    ],
  },
  analyze: {
    title: '牌谱分析指南',
    intro: '先用合成示例学会回放，再按需要导入一份自己的牌谱。',
    returnLink: ['返回手牌分析', routes.analyze.section.href({ section: 'hands' })],
    sections: [
      {
        title: '导入牌谱并选择分析模型',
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
        steps: [
          'Results 的实际净额按有结算样本的手牌统计，模型 EV 损失按已评分决策统计；不是全下调整 EV。',
          'Stats 可保存筛选配置并重新应用；换一批牌谱后，样本随当前筛选重新计算。',
        ],
        links: [
          ['打开 Results', routes.analyze.section.href({ section: 'results' })],
          ['打开 Stats', routes.analyze.section.href({ section: 'stats' })],
        ],
      },
    ],
  },
} as const satisfies Record<string, Guide>

export type GuideGroup = keyof typeof guides
export function isGuideGroup(group: string): group is GuideGroup {
  return Object.hasOwn(guides, group)
}
