import type { TranslationKey } from '../i18n/i18n.ts'
import type { IconName } from '../icons.tsx'
import type { WorkbenchPage } from './routes.ts'

export interface MegaTile {
  page: WorkbenchPage
  sub?: string
  tst: string
  titleKey: TranslationKey
  subKey: TranslationKey
  icon: IconName
  isNew?: boolean
}

export interface MegaMenuGroup {
  labelKey: TranslationKey
  menuKey: TranslationKey
  defaultSub: string
  guideKey: TranslationKey
  guideHref: string
  rows: ReadonlyArray<MegaTile>
}

export const megaMenus: Record<'study' | 'practice' | 'analyze', MegaMenuGroup> = {
  study: {
    labelKey: 'nav.study',
    menuKey: 'nav.studyMenu',
    defaultSub: 'strategy',
    guideKey: 'help.studyGuide',
    guideHref: '/study/guide',
    rows: [
      {
        page: 'study',
        sub: 'strategy',
        tst: 'study-menu-link-StudySolutions',
        titleKey: 'mega.study.solutions',
        subKey: 'mega.study.solutionsSub',
        icon: 'study',
      },
    ],
  },
  practice: {
    labelKey: 'nav.practice',
    menuKey: 'nav.practiceMenu',
    defaultSub: 'play',
    guideKey: 'help.practiceGuide',
    guideHref: '/practice/guide',
    rows: [
      {
        page: 'practice',
        sub: 'trainer',
        tst: 'practice-menu-link-PracticeTrainer',
        titleKey: 'mega.practice.trainer',
        subKey: 'mega.practice.trainerSub',
        icon: 'trainer',
      },
      {
        page: 'practice',
        sub: 'range',
        tst: 'practice-menu-link-PracticeRangeBuilder',
        titleKey: 'mega.practice.range',
        subKey: 'mega.practice.rangeSub',
        icon: 'range',
      },
      {
        page: 'practice',
        sub: 'sessions',
        tst: 'practice-menu-link-PracticeSessions',
        titleKey: 'mega.practice.sessions',
        subKey: 'mega.practice.sessionsSub',
        icon: 'sessions',
      },
      {
        page: 'practice',
        sub: 'stats',
        tst: 'practice-menu-link-PracticeStats',
        titleKey: 'mega.practice.stats',
        subKey: 'mega.practice.statsSub',
        icon: 'stats',
      },
    ],
  },
  analyze: {
    labelKey: 'nav.analyze',
    menuKey: 'nav.analyzeMenu',
    defaultSub: 'hands',
    guideKey: 'help.analyzeGuide',
    guideHref: '/analyze/guide',
    rows: [
      {
        page: 'analyze',
        sub: 'hands',
        tst: 'analyze-menu-link-AnalyzeHandsV4',
        titleKey: 'mega.analyze.hands',
        subKey: 'mega.analyze.handsSub',
        icon: 'hands',
      },
      {
        page: 'analyze',
        sub: 'reports',
        tst: 'analyze-menu-link-GtoReports',
        titleKey: 'mega.analyze.reports',
        subKey: 'mega.analyze.reportsSub',
        icon: 'gtoReports',
        isNew: true,
      },
      {
        page: 'analyze',
        sub: 'uploads',
        tst: 'analyze-menu-link-AnalyzeFilesV4',
        titleKey: 'mega.analyze.uploads',
        subKey: 'mega.analyze.uploadsSub',
        icon: 'uploads',
      },
    ],
  },
}

export type MegaGroup = keyof typeof megaMenus

export const megaGroups = Object.keys(megaMenus) as MegaGroup[]
