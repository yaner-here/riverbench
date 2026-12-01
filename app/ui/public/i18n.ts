/**
 * RiverBench Internationalization (i18n) Engine.
 * Supports 18 languages with full zh-CN & en dictionaries,
 * localized navigation/settings bundles, `/accounts/settings/` persistence,
 * and `rwb:lang-change` event broadcasting.
 */
import { routes } from '../../routes.ts'

export type LocaleCode =
  | 'en'
  | 'uk'
  | 'zh'
  | 'es'
  | 'it'
  | 'ko'
  | 'de'
  | 'ja'
  | 'nl'
  | 'ru'
  | 'pt'
  | 'fr'
  | 'th'
  | 'ro'
  | 'pl'
  | 'hu'
  | 'hr'
  | 'cs'

export interface LanguageOption {
  code: LocaleCode
  name: string
  native: string
  experimental?: boolean
}

export const SUPPORTED_LANGUAGES: ReadonlyArray<LanguageOption> = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'uk', name: 'Ukrainian', native: 'Українська' },
  { code: 'zh', name: 'Chinese', native: '简体中文' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'de', name: 'German', native: 'Deutsch' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'nl', name: 'Dutch', native: 'Nederlands', experimental: true },
  { code: 'ru', name: 'Russian', native: 'Русский' },
  { code: 'pt', name: 'Portuguese', native: 'Português' },
  { code: 'fr', name: 'French', native: 'Français' },
  { code: 'th', name: 'Thai', native: 'ไทย', experimental: true },
  { code: 'ro', name: 'Romanian', native: 'Română', experimental: true },
  { code: 'pl', name: 'Polish', native: 'Polski', experimental: true },
  { code: 'hu', name: 'Hungarian', native: 'Magyar', experimental: true },
  { code: 'hr', name: 'Croatian', native: 'Hrvatski', experimental: true },
  { code: 'cs', name: 'Czech', native: 'Čeština', experimental: true },
]

export const LOCALE_STORAGE_KEY = 'rwb:locale'
export const LANG_CHANGE_EVENT = 'rwb:lang-change'
export const LOCALE_COOKIE_NAME = 'rw_locale'

export function localeFromCookie(cookie: string | null): LocaleCode | undefined {
  const prefix = LOCALE_COOKIE_NAME + '='
  for (const part of cookie?.split(';') ?? []) {
    const entry = part.trim()
    if (entry.startsWith(prefix)) {
      const value = entry.slice(prefix.length)
      if (isSupportedLocale(value)) return value
    }
  }
}

export function localeHtmlLang(locale: LocaleCode): string {
  return locale === 'zh' ? 'zh-CN' : locale
}

const zhDict = {
  'page.dashboard': '仪表盘',
  'page.play': '扑克练习',
  'page.study': '策略研究',
  'page.practice': '站内练习',
  'page.analyze': '牌谱分析',
  'page.user': '账户与设置',
  'page.login': '登录',
  'page.register': '注册',
  'page.description': 'RiverBench 是德州扑克 GTO 求解、训练与复盘工作台。',
  'nav.home': 'RiverBench 首页',
  'nav.primary': '主导航',
  'nav.variant': '游戏变体',
  'nav.inDevelopment': '正在开发中，敬请期待',
  'nav.studyMenu': '学习菜单',
  'nav.practiceMenu': '站内练习菜单',
  'nav.analyzeMenu': '站外分析菜单',
  'nav.notifications': '通知',
  'nav.dismiss': '关闭提示',
  'nav.tourMessage': '在顶部切换德州扑克或 PLO，也可以进入学习、练习与分析工作台。',
  'account.guest': '未登录访客',
  'account.signInToSync': '请登录以同步数据',
  'user.lang.changed': '界面语言已切换为 {name}。',
  'user.settings': '账户与设置',
  'user.categories': '设置分类',
  'auth.mode': '认证方式',
  'auth.subtitle': '扑克学习与训练工作台',
  'auth.registerDescription': '新账户拥有独立的牌谱分析、训练统计、外观与快捷键设置。',
  'auth.loginDescription': '使用本地邮箱账户登录，或使用下方的演示账户。',
  'auth.invalidCredentials': '邮箱或密码错误，请重试或使用演示账户。',
  'auth.minimumPasswordLength': '至少 6 位字符',
  'auth.hidePassword': '隐藏密码',
  'auth.showPassword': '显示密码',
  'auth.hide': '隐藏',
  'auth.show': '显示',
  'auth.processing': '处理中…',
  'auth.demo': '快速体验演示账户',
  'auth.eliteUnlocked': 'Elite 已解锁',
  'auth.demoLogin': '登录演示账户',
  'auth.verifying': '正在验证登录凭证…',
  'auth.creatingAccount': '正在注册账户…',
  'auth.welcomeBack': '欢迎回来，{email}。正在打开工作台…',
  'auth.loginFailed': '登录失败，请检查输入信息。',
  'auth.registerFailed': '注册失败，请检查输入信息。',
  'auth.requestFailed': '认证请求失败。',
  'upgrade.currentPlan': '当前方案',
  'upgrade.currentAccount': '当前账户',
  'upgrade.monthlyLimit': '每月分析上限 {limit} 手',
  'upgrade.freeDescription': '每天查看 100 个翻前局面、1 个翻后解法，练习 10 手',
  'upgrade.starterDescription': '全部翻前局面，更多每日翻后查看和练习次数，可分析 150 手牌',
  'upgrade.eliteDescription': '完整解算库、自定义求解、节点锁定、聚合报告与牌谱分析',
  'upgrade.freeBadge': '基础体验',
  'upgrade.starterBadge': '热门',
  'upgrade.eliteBadge': '完整权限',
  'upgrade.codePlaceholder': '输入兑换码，如 RIVER2026',
  'upgrade.redeeming': '兑换中…',
  'upgrade.viewPlans': '查看订阅方案 →',
  'upgrade.missingCode': '请输入兑换码。',
  'upgrade.redeemFailed': '兑换失败，请核对兑换码。',
  'upgrade.redeemed': '兑换码 {code} 已生效。当前方案为 {plan}。',
  'ui.close': '关闭',
  // Topbar & Navigation
  'nav.play': '游戏',
  'nav.study': '学习',
  'nav.practice': '站内练习',
  'nav.analyze': '站外分析',
  'nav.upgrade': '升级',
  'nav.upload': '上传',
  'nav.focusMode': '专注模式',
  'nav.help': '帮助菜单',
  'nav.accountMenu': '账户菜单',
  'nav.newBadge': '新的',
  // Mega-menus
  'mega.study.solutions': '策略矩阵',
  'mega.study.solutionsSub': '研究任意牌面与决策节点',
  'mega.study.reports': '聚合报告',
  'mega.study.reportsSub': '比较不同翻牌面的行动频率',
  'mega.study.plans': '订阅方案',
  'mega.study.plansSub': '循序渐进学习 GTO 策略',
  'mega.study.coaching': '教练服务',
  'mega.study.coachingSub': '与职业牌手实时交流',
  'mega.study.spot': '每周练习',
  'mega.study.spotSub': '每周复盘一手经典牌局',
  'mega.practice.trainer': '训练器',
  'mega.practice.trainerSub': '与 GTO 对手练习',
  'mega.practice.range': '范围构建',
  'mega.practice.rangeSub': '练习构建起手牌范围',
  'mega.practice.sessions': '对局集',
  'mega.practice.sessionsSub': '回顾对局集、手牌和逐步决策',
  'mega.practice.stats': '统计数据',
  'mega.practice.statsSub': '查看整体练习表现',
  'mega.practice.drills': '练习预设',
  'mega.practice.drillsSub': '管理练习预设',
  'mega.practice.hands': '对局',
  'mega.practice.handsSub': '复盘手牌和逐步决策',
  'mega.analyze.hands': '手牌',
  'mega.analyze.handsSub': '查看已分析的手牌',
  'mega.analyze.stats': '统计数据',
  'mega.analyze.statsSub': '查看牌谱分析统计',
  'mega.analyze.uploads': '上传',
  'mega.analyze.uploadsSub': '导入牌谱并分析决策',
  'mega.analyze.results': '结果',
  'mega.analyze.resultsSub': '查看实际盈亏与模型评分',
  'mega.analyze.reports': '分析报告',
  'mega.analyze.reportsSub': '结果曲线、统计数据与 GTO 偏差报告',
  'mega.footerPrompt': '需要指导？查看',
  // Account & Help popovers
  'account.account': '账户',
  'account.subscription': '订阅',
  'account.analyzer': '分析设置',
  'account.appearance': '外观',
  'account.hotkeys': '快捷键',
  'account.lang': '语言',
  'account.logout': '注销',
  'help.tour': '新手引导',
  'help.studyGuide': '研究指南',
  'help.practiceGuide': '训练指南',
  'help.analyzeGuide': '牌谱分析指南',
  'help.hotkeys': '快捷键一览',
  // Upload drawer & Upgrade modal
  'upload.title': '上传手牌历史',
  'upload.tabUpload': '上传',
  'upload.tabAnalyses': '分析记录',
  'upload.tabAll': '全部上传记录',
  'upload.dropTitle': '拖放或粘贴您的手牌历史',
  'upload.dropHint': '支持 PokerStars / GGPoker / WPT / RiverBench 手牌历史文件',
  'upload.selectFile': '选择文件',
  'upload.selectFolder': '选择文件夹',
  'upload.autoUpload': '尝试自动上传',
  'upload.gameSettings': '游戏设置',
  'upload.change': '更改',
  'upload.submit': '解析并导入手牌',
  'upgrade.title': 'RiverBench 版本方案对比',
  'upgrade.redeemCode': '兑换优惠码 / 礼品码',
  'upgrade.redeemBtn': '立即兑换',
  // Dashboard
  'dash.title': '仪表盘',
  'dash.practiceStats': '站内练习数据',
  'dash.analyzeStats': '站外分析数据',
  'dash.viewAll': '查看全部 →',
  'dash.hands': '手牌',
  'dash.actions': '行动',
  'dash.mistakes': '错误',
  'dash.gtoScore': 'GTO 评分',
  'dash.evLoss': 'EV 损失',
  'dash.joinUpgrade': '升级以加入',
  'dash.editModalTitle': '自定义仪表盘',
  'dash.resetDefault': '恢复到默认',
  'dash.confirm': '确认',
  // User Settings Nav & Sections
  'user.nav.account': '账户',
  'user.nav.subscription': '订阅',
  'user.nav.gameSettings': '分析设置',
  'user.nav.appearance': '外观',
  'user.nav.hotkeys': '快捷键',
  'user.nav.lang': '语言',
  'user.account.title': '账户',
  'user.subscription.title': '订阅',
  'user.gameSettings.title': '分析设置',
  'user.appearance.title': '外观',
  'user.hotkeys.title': '快捷键',
  'user.lang.title': '语言',
  'user.lang.experimental': '实验性',
  'user.lang.backHome': '返回首页',
  // Auth
  'auth.loginTitle': '登录 RiverBench',
  'auth.registerTitle': '注册 RiverBench',
  'auth.email': '邮箱',
  'auth.password': '密码',
  'auth.displayName': '昵称',
  'auth.loginSubmit': '登录',
  'auth.registerSubmit': '注册',
} as const

export type TranslationKey = keyof typeof zhDict

const enDict: Record<TranslationKey, string> = {
  'nav.home': 'RiverBench Home',
  'nav.primary': 'Main navigation',
  'nav.variant': 'Game variant',
  'nav.inDevelopment': 'In development',
  'nav.studyMenu': 'Study menu',
  'nav.practiceMenu': 'Practice menu',
  'nav.analyzeMenu': 'Analyze menu',
  'nav.notifications': 'Notifications',
  'nav.dismiss': 'Dismiss notification',
  'nav.tourMessage': 'Use the top bar to switch between Hold’em and PLO or open Study, Practice, and Analyze.',
  'account.guest': 'Guest',
  'account.signInToSync': 'Sign in to synchronize your data',
  'user.lang.changed': 'Interface language changed to {name}.',
  'user.settings': 'Account and settings',
  'user.categories': 'Settings categories',
  'auth.mode': 'Authentication mode',
  'auth.subtitle': 'Poker study and practice workspace',
  'auth.registerDescription': 'A new account has its own hand analysis, training statistics, appearance, and shortcuts.',
  'auth.loginDescription': 'Sign in with your local account or use the demo account below.',
  'auth.invalidCredentials': 'Incorrect email or password. Try again or use the demo account.',
  'auth.minimumPasswordLength': 'At least 6 characters',
  'auth.hidePassword': 'Hide password',
  'auth.showPassword': 'Show password',
  'auth.hide': 'Hide',
  'auth.show': 'Show',
  'auth.processing': 'Processing…',
  'auth.demo': 'Try the demo account',
  'auth.eliteUnlocked': 'Elite unlocked',
  'auth.demoLogin': 'Sign in to demo account',
  'auth.verifying': 'Verifying credentials…',
  'auth.creatingAccount': 'Creating your account…',
  'auth.welcomeBack': 'Welcome back, {email}. Opening the workspace…',
  'auth.loginFailed': 'Sign-in failed. Check your credentials.',
  'auth.registerFailed': 'Registration failed. Check your information.',
  'auth.requestFailed': 'Authentication request failed.',
  'upgrade.currentPlan': 'Current plan',
  'upgrade.currentAccount': 'Current account',
  'upgrade.monthlyLimit': 'Monthly analysis limit: {limit} hands',
  'upgrade.freeDescription': '100 preflop spots, 1 postflop solution, and 10 practice hands per day',
  'upgrade.starterDescription': 'All preflop spots, more daily postflop views and practice hands, and 150 hand analyses',
  'upgrade.eliteDescription': 'Full solution library, custom solving, node locking, aggregated reports, and hand analysis',
  'upgrade.freeBadge': 'Basic',
  'upgrade.starterBadge': 'Popular',
  'upgrade.eliteBadge': 'Full access',
  'upgrade.codePlaceholder': 'Enter a code such as RIVER2026',
  'upgrade.redeeming': 'Redeeming…',
  'upgrade.viewPlans': 'Compare subscription plans →',
  'upgrade.missingCode': 'Enter a promo code.',
  'upgrade.redeemFailed': 'Redemption failed. Check the code.',
  'upgrade.redeemed': 'Code {code} was redeemed. Your plan is now {plan}.',
  'ui.close': 'Close',
  'page.dashboard': 'Dashboard',
  'page.play': 'Poker Practice',
  'page.study': 'Strategy Study',
  'page.practice': 'Practice',
  'page.analyze': 'Hand History Analysis',
  'page.user': 'Account and Settings',
  'page.login': 'Sign In',
  'page.register': 'Register',
  'page.description': 'RiverBench is a workspace for solving, practicing, and reviewing GTO poker decisions.',
  'nav.play': 'Play',
  'nav.study': 'Study',
  'nav.practice': 'Practice',
  'nav.analyze': 'Analyze',
  'nav.upgrade': 'Upgrade',
  'nav.upload': 'Upload',
  'nav.focusMode': 'Focus Mode',
  'nav.help': 'Help menu',
  'nav.accountMenu': 'Account menu',
  'nav.newBadge': 'NEW',
  'mega.study.solutions': 'Strategy Matrix',
  'mega.study.solutionsSub': 'Study any spot you want',
  'mega.study.reports': 'Aggregated Reports',
  'mega.study.reportsSub': 'Study board frequencies',
  'mega.study.plans': 'Study Plans',
  'mega.study.plansSub': 'Structured GTO lessons',
  'mega.study.coaching': 'Coaching',
  'mega.study.coachingSub': 'Live coaching with PROs',
  'mega.study.spot': 'Weekly Practice',
  'mega.study.spotSub': 'A famous hand every week',
  'mega.practice.trainer': 'Trainer',
  'mega.practice.trainerSub': 'Play vs. GTO opponent',
  'mega.practice.range': 'Range Builder',
  'mega.practice.rangeSub': 'Practice range construction',
  'mega.practice.sessions': 'Sessions & Hands',
  'mega.practice.sessionsSub': 'Review sessions, hands, and decisions',
  'mega.practice.stats': 'Stats',
  'mega.practice.statsSub': 'Check your overall performance',
  'mega.practice.drills': 'Drills',
  'mega.practice.drillsSub': 'Manage training drills',
  'mega.practice.hands': 'Hands',
  'mega.practice.handsSub': 'Review practice hands and decisions',
  'mega.analyze.hands': 'Hands',
  'mega.analyze.handsSub': 'Study analyzed hands',
  'mega.analyze.stats': 'Stats',
  'mega.analyze.statsSub': 'Check your overall performance',
  'mega.analyze.uploads': 'Uploads',
  'mega.analyze.uploadsSub': 'Analyze your game',
  'mega.analyze.results': 'Results',
  'mega.analyze.resultsSub': 'Analyze your hands with ease',
  'mega.analyze.reports': 'Reports & Stats',
  'mega.analyze.reportsSub': 'Results graph, stats & GTO reports',
  'mega.footerPrompt': 'Feeling lost? Try our',
  'account.account': 'Account',
  'account.subscription': 'Subscription',
  'account.analyzer': 'Analyzer Settings',
  'account.appearance': 'Appearance',
  'account.hotkeys': 'Hotkeys',
  'account.lang': 'Language',
  'account.logout': 'Log out',
  'help.tour': 'Start tour',
  'help.studyGuide': 'Study Guide',
  'help.practiceGuide': 'Practice Guide',
  'help.analyzeGuide': 'Hand History Analysis Guide',
  'help.hotkeys': 'Keyboard Shortcuts',
  'upload.title': 'Upload Hand History',
  'upload.tabUpload': 'Upload',
  'upload.tabAnalyses': 'Analyses',
  'upload.tabAll': 'All uploads',
  'upload.dropTitle': 'Drop or paste your hand history',
  'upload.dropHint': 'Supports PokerStars / GGPoker / WPT / RiverBench hand history files',
  'upload.selectFile': 'Select files',
  'upload.selectFolder': 'Select folder',
  'upload.autoUpload': 'Try automatic upload',
  'upload.gameSettings': 'Game settings',
  'upload.change': 'Change',
  'upload.submit': 'Parse & Upload Hands',
  'upgrade.title': 'RiverBench Tiers',
  'upgrade.redeemCode': 'Redeem Promo / Gift Code',
  'upgrade.redeemBtn': 'Redeem Code',
  'dash.title': 'Dashboard',
  'dash.practiceStats': 'Practice Stats',
  'dash.analyzeStats': 'Analyze Stats',
  'dash.viewAll': 'View all →',
  'dash.hands': 'Hands',
  'dash.actions': 'Actions',
  'dash.mistakes': 'Mistakes',
  'dash.gtoScore': 'GTO Score',
  'dash.evLoss': 'EV Loss',
  'dash.joinUpgrade': 'Upgrade to join',
  'dash.editModalTitle': 'Customize Dashboard',
  'dash.resetDefault': 'Reset to default',
  'dash.confirm': 'Confirm',
  'user.nav.account': 'Account',
  'user.nav.subscription': 'Subscription',
  'user.nav.gameSettings': 'Analyzer',
  'user.nav.appearance': 'Appearance',
  'user.nav.hotkeys': 'Hotkeys',
  'user.nav.lang': 'Language',
  'user.account.title': 'Account',
  'user.subscription.title': 'Subscription',
  'user.gameSettings.title': 'Analyzer Settings',
  'user.appearance.title': 'Appearance',
  'user.hotkeys.title': 'Hotkeys',
  'user.lang.title': 'Language',
  'user.lang.experimental': 'Experimental',
  'user.lang.backHome': 'Back to Dashboard',
  'auth.loginTitle': 'Sign in to RiverBench',
  'auth.registerTitle': 'Register for RiverBench',
  'auth.email': 'Email',
  'auth.password': 'Password',
  'auth.displayName': 'Display Name',
  'auth.loginSubmit': 'Sign In',
  'auth.registerSubmit': 'Create Account',
}

const localizedOverrides: Partial<Record<LocaleCode, Partial<Record<TranslationKey, string>>>> = {
  ja: {
    'nav.play': 'プレイ',
    'nav.study': '学習',
    'nav.practice': '練習',
    'nav.analyze': '分析',
    'nav.upgrade': 'アップグレード',
    'nav.upload': 'アップロード',
    'nav.newBadge': '新着',
    'account.account': 'アカウント',
    'account.subscription': 'サブスクリプション',
    'account.appearance': '外観',
    'account.hotkeys': 'ホットキー',
    'account.lang': '言語',
    'account.logout': 'ログアウト',
    'dash.practiceStats': '練習統計',
    'dash.analyzeStats': '分析統計',
    'user.nav.account': 'アカウント',
    'user.nav.subscription': 'サブスクリプション',
    'user.nav.gameSettings': 'アナライザー',
    'user.nav.appearance': '外観',
    'user.nav.hotkeys': 'ホットキー',
    'user.nav.lang': '言語',
    'user.lang.title': '言語',
    'user.lang.experimental': '実験的',
    'user.lang.backHome': 'ダッシュボードへ戻る',
  },
  ko: {
    'nav.play': '플레이',
    'nav.study': '학습',
    'nav.practice': '연습',
    'nav.analyze': '분석',
    'nav.upgrade': '업그레이드',
    'nav.upload': '업로드',
    'account.account': '계정',
    'account.subscription': '구독',
    'account.appearance': '외관',
    'account.hotkeys': '단축키',
    'account.lang': '언어',
    'account.logout': '로그아웃',
    'dash.practiceStats': '연습 통계',
    'dash.analyzeStats': '분석 통계',
    'user.nav.account': '계정',
    'user.nav.subscription': '구독',
    'user.nav.gameSettings': '분석기',
    'user.nav.appearance': '외관',
    'user.nav.hotkeys': '단축키',
    'user.nav.lang': '언어',
    'user.lang.title': '언어',
    'user.lang.experimental': '실험적',
  },
  es: {
    'nav.play': 'Jugar',
    'nav.study': 'Estudiar',
    'nav.practice': 'Practicar',
    'nav.analyze': 'Analizar',
    'nav.upgrade': 'Mejorar',
    'nav.upload': 'Subir',
    'account.account': 'Cuenta',
    'account.subscription': 'Suscripción',
    'account.appearance': 'Apariencia',
    'account.hotkeys': 'Atajos',
    'account.lang': 'Idioma',
    'account.logout': 'Cerrar sesión',
    'user.lang.title': 'Idioma',
    'user.lang.experimental': 'Experimental',
  },
  de: {
    'nav.play': 'Spielen',
    'nav.study': 'Lernen',
    'nav.practice': 'Üben',
    'nav.analyze': 'Analysieren',
    'nav.upgrade': 'Upgrade',
    'nav.upload': 'Hochladen',
    'account.account': 'Konto',
    'account.subscription': 'Abo',
    'account.appearance': 'Darstellung',
    'account.hotkeys': 'Tastenkürzel',
    'account.lang': 'Sprache',
    'account.logout': 'Abmelden',
    'user.lang.title': 'Sprache',
    'user.lang.experimental': 'Experimentell',
  },
  fr: {
    'nav.play': 'Jouer',
    'nav.study': 'Étudier',
    'nav.practice': 'Pratiquer',
    'nav.analyze': 'Analyser',
    'nav.upgrade': 'Améliorer',
    'nav.upload': 'Importer',
    'account.account': 'Compte',
    'account.subscription': 'Abonnement',
    'account.appearance': 'Apparence',
    'account.hotkeys': 'Raccourcis',
    'account.lang': 'Langue',
    'account.logout': 'Déconnexion',
    'user.lang.title': 'Langue',
    'user.lang.experimental': 'Expérimental',
  },
  it: {
    'nav.play': 'Gioca',
    'nav.study': 'Studia',
    'nav.practice': 'Pratica',
    'nav.analyze': 'Analizza',
    'account.account': 'Account',
    'account.appearance': 'Aspetto',
    'account.hotkeys': 'Scorciatoie',
    'account.lang': 'Lingua',
    'account.logout': 'Esci',
    'user.lang.title': 'Lingua',
  },
  pt: {
    'nav.play': 'Jogar',
    'nav.study': 'Estudar',
    'nav.practice': 'Praticar',
    'nav.analyze': 'Analisar',
    'account.account': 'Conta',
    'account.subscription': 'Assinatura',
    'account.appearance': 'Aparência',
    'account.hotkeys': 'Atalhos',
    'account.lang': 'Idioma',
    'account.logout': 'Sair',
    'user.lang.title': 'Idioma',
  },
  ru: {
    'nav.play': 'Играть',
    'nav.study': 'Изучать',
    'nav.practice': 'Тренировка',
    'nav.analyze': 'Анализ',
    'nav.upgrade': 'Улучшить',
    'nav.upload': 'Загрузить',
    'account.account': 'Аккаунт',
    'account.subscription': 'Подписка',
    'account.appearance': 'Внешний вид',
    'account.hotkeys': 'Горячие клавиши',
    'account.lang': 'Язык',
    'account.logout': 'Выйти',
    'user.lang.title': 'Язык',
  },
  uk: {
    'nav.play': 'Грати',
    'nav.study': 'Вивчати',
    'nav.practice': 'Тренування',
    'nav.analyze': 'Аналіз',
    'account.account': 'Акаунт',
    'account.subscription': 'Підписка',
    'account.appearance': 'Вигляд',
    'account.hotkeys': 'Гарячі клавіші',
    'account.lang': 'Мова',
    'account.logout': 'Вийти',
    'user.lang.title': 'Мова',
  },
  nl: {
    'nav.play': 'Spelen',
    'nav.study': 'Studeren',
    'nav.practice': 'Oefenen',
    'nav.analyze': 'Analyseren',
    'account.lang': 'Taal',
    'user.lang.title': 'Taal',
    'user.lang.experimental': 'Experimenteel',
  },
  pl: {
    'nav.play': 'Graj',
    'nav.study': 'Nauka',
    'nav.practice': 'Trening',
    'nav.analyze': 'Analiza',
    'account.lang': 'Język',
    'user.lang.title': 'Język',
    'user.lang.experimental': 'Eksperymentalny',
  },
  ro: {
    'nav.play': 'Joacă',
    'nav.study': 'Studiu',
    'nav.practice': 'Practică',
    'nav.analyze': 'Analiză',
    'account.lang': 'Limbă',
    'user.lang.title': 'Limbă',
  },
  hu: {
    'nav.play': 'Játék',
    'nav.study': 'Tanulás',
    'nav.practice': 'Gyakorlás',
    'nav.analyze': 'Elemzés',
    'account.lang': 'Nyelv',
    'user.lang.title': 'Nyelv',
  },
  hr: {
    'nav.play': 'Igraj',
    'nav.study': 'Učenje',
    'nav.practice': 'Vježba',
    'nav.analyze': 'Analiza',
    'account.lang': 'Jezik',
    'user.lang.title': 'Jezik',
  },
  cs: {
    'nav.play': 'Hrát',
    'nav.study': 'Studium',
    'nav.practice': 'Trénink',
    'nav.analyze': 'Analýza',
    'account.lang': 'Jazyk',
    'user.lang.title': 'Jazyk',
  },
  th: {
    'nav.play': 'เล่น',
    'nav.study': 'ศึกษา',
    'nav.practice': 'ฝึกฝน',
    'nav.analyze': 'วิเคราะห์',
    'account.lang': 'ภาษา',
    'user.lang.title': 'ภาษา',
  },
}

export const DICTIONARIES: Record<LocaleCode, Record<TranslationKey, string>> = SUPPORTED_LANGUAGES.reduce(
  (acc, lang) => {
    if (lang.code === 'zh') {
      acc.zh = { ...zhDict }
    } else if (lang.code === 'en') {
      acc.en = { ...enDict }
    } else {
      acc[lang.code] = { ...enDict, ...(localizedOverrides[lang.code] ?? {}) }
    }
    return acc
  },
  {} as Record<LocaleCode, Record<TranslationKey, string>>,
)

export function isSupportedLocale(code: string): code is LocaleCode {
  return SUPPORTED_LANGUAGES.some((l) => l.code === code)
}

let activeLocale: LocaleCode | undefined
let pendingSave = Promise.resolve()

function browserLocalePreference(): LocaleCode | undefined {
  if (typeof document !== 'undefined') {
    const cookieLocale = localeFromCookie(document.cookie)
    if (cookieLocale) return cookieLocale
  }
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY)
    if (saved && isSupportedLocale(saved)) return saved
  } catch {
    // Storage can be unavailable in a restricted browser.
  }
}

function documentLocale(): LocaleCode {
  const rendered = typeof document === 'undefined' ? undefined : document.documentElement.dataset?.locale
  return rendered && isSupportedLocale(rendered) ? rendered : 'zh'
}

export function getLocale(): LocaleCode {
  if (typeof window === 'undefined') return 'zh'
  return activeLocale ?? browserLocalePreference() ?? documentLocale()
}

export function initializeBrowserLocale(): void {
  if (typeof window === 'undefined') return
  const preference = browserLocalePreference()
  // Migrate an existing browser choice while leaving the server's default free to follow the account on sign-in.
  void setLocale(preference ?? documentLocale(), { persistRemote: false, persistLocal: preference !== undefined })
}

export function t(key: TranslationKey, locale: LocaleCode = getLocale()): string {
  const dict = DICTIONARIES[locale] ?? zhDict
  return dict[key] ?? enDict[key] ?? zhDict[key]
}

export async function setLocale(
  code: LocaleCode,
  options: { persistRemote?: boolean; persistLocal?: boolean } = {},
): Promise<LocaleCode> {
  if (!isSupportedLocale(code) || typeof window === 'undefined') return getLocale()
  activeLocale = code
  const { persistRemote = true, persistLocal = true } = options

  if (typeof document !== 'undefined') {
    document.documentElement.lang = localeHtmlLang(code)
    document.documentElement.setAttribute('data-locale', code)
    const titleKey = document.documentElement.dataset?.titleKey
    if (titleKey && Object.hasOwn(zhDict, titleKey)) {
      document.title = t(titleKey as TranslationKey, code) + ' - RiverBench'
    }
    if (persistLocal) {
      const secure = window.location.protocol === 'https:' ? '; Secure' : ''
      document.cookie = LOCALE_COOKIE_NAME + '=' + code + '; Path=/; Max-Age=31536000; SameSite=Lax' + secure
    }
  }

  if (persistLocal) {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, code)
    } catch {
      // ignore
    }
  }

  window.dispatchEvent(new CustomEvent(LANG_CHANGE_EVENT, { detail: { locale: code } }))
  if (persistRemote && typeof fetch === 'function') {
    pendingSave = pendingSave.then(() => fetch(routes.workbenchApi.accountsSettingsPatch.href(), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: code }),
    })).then(() => undefined, () => undefined)
    await pendingSave
  }

  return code
}
