/**
 * River Workbench Internationalization (i18n) Engine.
 * Supports all 18 River Workbench languages with full zh-CN & en dictionaries,
 * localized navigation/settings bundles, `/accounts/settings/` persistence,
 * and `workbench:lang-change` event broadcasting.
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

export const LOCALE_STORAGE_KEY = 'workbench:locale'
export const LANG_CHANGE_EVENT = 'workbench:lang-change'

const zhDict = {
  // Topbar & Navigation
  'nav.play': '游戏',
  'nav.study': '学习',
  'nav.practice': '练习',
  'nav.analyze': '分析',
  'nav.upgrade': '升级',
  'nav.upload': '上传',
  'nav.focusMode': '专注模式',
  'nav.help': '帮助菜单',
  'nav.accountMenu': '账户菜单',
  'nav.newBadge': '新的',
  'nav.toolsLink': '权益与 ICM 计算器（本地工具）',
  // Mega-menus
  'mega.study.solutions': '学习',
  'mega.study.solutionsSub': 'Study any spot you want',
  'mega.study.reports': '聚合报告',
  'mega.study.reportsSub': 'Study board frequencies',
  'mega.study.plans': '订阅方案',
  'mega.study.plansSub': 'Structured GTO lessons',
  'mega.study.coaching': '教练服务',
  'mega.study.coachingSub': 'Live coaching with PROs',
  'mega.study.spot': 'Weekly Practice',
  'mega.study.spotSub': 'A famous hand every week',
  'mega.practice.trainer': '训练器',
  'mega.practice.trainerSub': 'Play vs. GTO opponent',
  'mega.practice.range': '范围构建',
  'mega.practice.rangeSub': 'Practice range construction',
  'mega.practice.sessions': 'Sessions',
  'mega.practice.sessionsSub': 'Review practiced sessions',
  'mega.practice.stats': '统计数据',
  'mega.practice.statsSub': 'Check your overall performance',
  'mega.practice.drills': '练习预设',
  'mega.practice.drillsSub': 'Manage training drills',
  'mega.practice.hands': '手牌',
  'mega.practice.handsSub': 'Review practiced hands',
  'mega.analyze.hands': '手牌',
  'mega.analyze.handsSub': 'Study analyzed hands',
  'mega.analyze.stats': '统计数据',
  'mega.analyze.statsSub': 'Check your overall performance',
  'mega.analyze.uploads': '上传',
  'mega.analyze.uploadsSub': 'Analyze your game',
  'mega.analyze.results': '结果',
  'mega.analyze.resultsSub': 'Analyze your hands with ease',
  'mega.analyze.reports': 'GTO 报告',
  'mega.analyze.reportsSub': 'Compare yourself to GTO',
  'mega.footerPrompt': '需要指导？查看',
  // Account & Help popovers
  'account.account': '账户',
  'account.subscription': '订阅',
  'account.analyzer': 'Analyzer Settings',
  'account.appearance': '外观',
  'account.hotkeys': '快捷键',
  'account.insider': 'Insider',
  'account.lang': '语言',
  'account.logout': '注销',
  'help.tour': 'Start tour',
  'help.center': 'Help Center',
  'help.discord': 'Get help on Discord',
  'help.chat': '在线客服',
  'help.suggest': '提出建议',
  'help.email': 'Email',
  // Upload drawer & Upgrade modal
  'upload.title': '上传手牌历史',
  'upload.tabUpload': '上传',
  'upload.tabAnalyses': 'Analyses',
  'upload.tabAll': '全部上传记录',
  'upload.dropTitle': '拖放或粘贴您的手牌历史',
  'upload.dropHint': '支持 PokerStars / GGPoker / WPT / RiverBench 手牌历史文件',
  'upload.selectFile': '选择文件',
  'upload.selectFolder': '选择文件夹',
  'upload.autoUpload': '尝试自动上传',
  'upload.gameSettings': '游戏设置',
  'upload.change': '更改',
  'upload.submit': '解析并导入手牌',
  'upgrade.title': 'River Workbench 订阅版本对比',
  'upgrade.redeemCode': '兑换优惠码 / 礼品码',
  'upgrade.redeemBtn': '立即兑换',
  // Dashboard
  'dash.title': 'Dashboard',
  'dash.practiceStats': '练习模式数据',
  'dash.analyzeStats': '分析数据',
  'dash.viewAll': '查看全部 →',
  'dash.hands': '手牌',
  'dash.actions': '行动',
  'dash.mistakes': '错误',
  'dash.workbenchScore': 'Workbench分数',
  'dash.gtoScore': 'GTO 评分',
  'dash.evLoss': 'EV 损失',
  'dash.joinUpgrade': '升级以加入',
  'dash.editModalTitle': '自定义仪表盘',
  'dash.resetDefault': '恢复到默认',
  'dash.confirm': '确认',
  // User Settings Nav & Sections
  'user.nav.account': '账户',
  'user.nav.subscription': '订阅',
  'user.nav.gameSettings': '分析器',
  'user.nav.appearance': '外观',
  'user.nav.hotkeys': '快捷键',
  'user.nav.insider': 'Insider',
  'user.nav.lang': '语言',
  'user.account.title': '账户',
  'user.subscription.title': '订阅',
  'user.gameSettings.title': 'Analyzer 游戏设置',
  'user.appearance.title': '外观',
  'user.hotkeys.title': '快捷键',
  'user.insider.title': 'Insider Program',
  'user.lang.title': '语言',
  'user.lang.experimental': '实验性',
  'user.lang.backHome': '返回首页',
  // Auth
  'auth.loginTitle': '登录 River Workbench',
  'auth.registerTitle': '创建隔离账户',
  'auth.email': '邮箱',
  'auth.password': '密码',
  'auth.displayName': '昵称',
  'auth.loginSubmit': '登录',
  'auth.registerSubmit': '创建账户并进入',
} as const

export type TranslationKey = keyof typeof zhDict

const enDict: Record<TranslationKey, string> = {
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
  'nav.toolsLink': 'Equity & ICM Calculator (Local)',
  'mega.study.solutions': 'Study',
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
  'mega.practice.sessions': 'Sessions',
  'mega.practice.sessionsSub': 'Review practiced sessions',
  'mega.practice.stats': 'Stats',
  'mega.practice.statsSub': 'Check your overall performance',
  'mega.practice.drills': 'Drills',
  'mega.practice.drillsSub': 'Manage training drills',
  'mega.practice.hands': 'Hands',
  'mega.practice.handsSub': 'Review practiced hands',
  'mega.analyze.hands': 'Hands',
  'mega.analyze.handsSub': 'Study analyzed hands',
  'mega.analyze.stats': 'Stats',
  'mega.analyze.statsSub': 'Check your overall performance',
  'mega.analyze.uploads': 'Uploads',
  'mega.analyze.uploadsSub': 'Analyze your game',
  'mega.analyze.results': 'Results',
  'mega.analyze.resultsSub': 'Analyze your hands with ease',
  'mega.analyze.reports': 'GTO Reports',
  'mega.analyze.reportsSub': 'Compare yourself to GTO',
  'mega.footerPrompt': 'Feeling lost? Try our',
  'account.account': 'Account',
  'account.subscription': 'Subscription',
  'account.analyzer': 'Analyzer Settings',
  'account.appearance': 'Appearance',
  'account.hotkeys': 'Hotkeys',
  'account.insider': 'Insider',
  'account.lang': 'Language',
  'account.logout': 'Log out',
  'help.tour': 'Start tour',
  'help.center': 'Help Center',
  'help.discord': 'Get help on Discord',
  'help.chat': 'Live chat',
  'help.suggest': 'Submit suggestion',
  'help.email': 'Email',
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
  'upgrade.title': 'River Workbench Subscription Tiers',
  'upgrade.redeemCode': 'Redeem Promo / Gift Code',
  'upgrade.redeemBtn': 'Redeem Code',
  'dash.title': 'Dashboard',
  'dash.practiceStats': 'Practice Stats',
  'dash.analyzeStats': 'Analyze Stats',
  'dash.viewAll': 'View all →',
  'dash.hands': 'Hands',
  'dash.actions': 'Actions',
  'dash.mistakes': 'Mistakes',
  'dash.workbenchScore': 'EV Score',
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
  'user.nav.insider': 'Insider',
  'user.nav.lang': 'Language',
  'user.account.title': 'Account',
  'user.subscription.title': 'Subscription',
  'user.gameSettings.title': 'Analyzer Settings',
  'user.appearance.title': 'Appearance',
  'user.hotkeys.title': 'Hotkeys',
  'user.insider.title': 'Insider Program',
  'user.lang.title': 'Language',
  'user.lang.experimental': 'Experimental',
  'user.lang.backHome': 'Back to Dashboard',
  'auth.loginTitle': 'Sign in to River Workbench',
  'auth.registerTitle': 'Create Isolated Account',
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

let activeLocale: LocaleCode = 'zh'

export function getLocale(): LocaleCode {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY)
      if (saved && isSupportedLocale(saved)) {
        activeLocale = saved
        return saved
      }
    } catch {
      // ignore
    }
  }
  return activeLocale
}

export function t(key: TranslationKey, locale: LocaleCode = getLocale()): string {
  const dict = DICTIONARIES[locale] ?? zhDict
  return dict[key] ?? enDict[key] ?? zhDict[key]
}

export async function setLocale(
  code: LocaleCode,
  options: { persistRemote?: boolean; persistLocal?: boolean } = {},
): Promise<LocaleCode> {
  if (!isSupportedLocale(code)) return activeLocale
  activeLocale = code
  const { persistRemote = true, persistLocal = true } = options

  if (typeof document !== 'undefined') {
    document.documentElement.lang = code === 'zh' ? 'zh-CN' : code
    document.documentElement.setAttribute('data-locale', code)
  }

  if (persistLocal && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, code)
    } catch {
      // ignore
    }
  }

  if (persistRemote && typeof fetch === 'function' && typeof window !== 'undefined') {
    await fetch(routes.workbenchApi.accountsSettingsPatch.href(), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: code }),
    }).catch(() => undefined)
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LANG_CHANGE_EVENT, { detail: { locale: code } }))
  }

  return code
}
