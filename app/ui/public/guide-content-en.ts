import { routes } from '../../routes.ts'
import type { Guide, GuideGroup } from './guide-content.ts'

export const englishGuides: Record<GuideGroup, Guide> = {
  study: {
    title: 'Study Guide',
    badge: 'Precomputed GTO library and browser CFR',
    intro: 'Start from a specific spot, read the action frequencies and EV of each combination, and send the decision to the trainer for focused practice.',
    returnLink: ['Back to strategy study', routes.study.strategy.href()],
    sections: [
      {
        title: 'Choose a spot and read its range',
        subtitle: 'Strategy matrix and exact combinations',
        steps: [
          'Choose the street, board, and decision in the study workspace. After it loads, check that the available actions match the node you want to compare.',
          'Select a hand class in the matrix to see its available suit combinations and action frequencies. The board rules out blocked combinations.',
          'The inspector displays exact combinations, filters, action frequencies, a range summary, and blocker effects side by side.',
        ],
        links: [],
      },
      {
        title: 'Check the coverage and solve custom spots',
        subtitle: 'Aggregated reports and browser CFR',
        steps: [
          'Check the solver label. A library hit returns a precomputed strategy, while custom and uncached spots use CFR in a browser worker.',
          'Filter aggregated reports by suit texture, pairs, connectivity, and board subset to compare continuation-bet and check frequencies.',
        ],
        links: [['Open aggregated reports', routes.study.section.href({ section: 'reports' })]],
      },
      {
        title: 'Turn a finding into a drill',
        subtitle: 'Move from study to focused practice',
        steps: [
          'Select “Practice this spot” to start a drill with the current board, stack depth, and action line.',
          'Use aggregated flop reports to find board textures you want to practice, then open those spots in the trainer.',
        ],
        links: [['Open the GTO trainer', routes.practice.section.href({ section: 'trainer' })]],
      },
    ],
  },
  practice: {
    title: 'Practice Guide',
    badge: 'Local GTO library and browser CFR',
    intro: 'Learn to use the trainer, manage drills, read the five decision grades, build ranges, and review sessions, hands, and individual decisions.',
    returnLink: ['Back to the trainer', routes.practice.section.href({ section: 'trainer' })],
    sections: [
      {
        title: 'Use the trainer and the drills dock',
        subtitle: 'Practice across one to four tables',
        steps: [
          'Open the drills dock to browse all, personal, or built-in drills. Filter by format, favorites, name, and one or more tags.',
          'Create a drill with a solver library, stack depth, starting street, pot type, and player positions. You can also clone built-in drills, edit your drills, or import and export them as JSON.',
          'Start from a drill or use “Start Training” below the table. Open settings to change the number of tables, board textures, hand filters, RNG, frequency input, time bank, or learning mode.',
        ],
        links: [['Open the practice hub', routes.practice.section.href({ section: 'play' })]],
      },
      {
        title: 'Use RNG, frequency input, and the inspector',
        subtitle: 'Practice mixed strategies',
        steps: [
          'Turn on RNG above the table. The trainer maps a roll from 0 to 100 to a target action using the cumulative GTO frequencies.',
          'Choose frequency input in the mode settings to assign a percentage to each action and compare your mix with the reference strategy.',
          'After you answer, the inspector shows the 13×13 strategy matrix, range equity, blocker effects, session history, and pot odds. Learning mode shows the reference before you act.',
        ],
        links: [],
      },
      {
        title: 'Enter frequencies for a whole range',
        subtitle: 'Range Builder',
        steps: [
          'Select an action and a weight such as 25%, 50%, or 100%. Click or drag across the 169 hand classes to build the range.',
          'Choose one of three grading tolerances. Undo, redo, or reset as needed. Submitting compares each cell with the GTO reference and records your score.',
          'Select “Practice this spot” to try the same decision in the trainer.',
        ],
        links: [['Open Range Builder', routes.practice.section.href({ section: 'range-builder' })]],
      },
      {
        title: 'Review sessions, hands, and decisions',
        subtitle: 'Follow the links from trends to individual choices',
        steps: [
          'Training is saved in local SQLite. Decisions belong to hands, and hands belong to sessions.',
          'Open a session to review its hands, rename it, or filter its results. From the hands list, follow the links to a session, an individual decision, or its strategy view.',
          'Use Stats to track hands played, average GTO score, scores over the latest 100 hands, and results by pot type. Open a pot type to see its hands.',
        ],
        links: [
          ['Open sessions', routes.practice.section.href({ section: 'sessions' })],
          ['View all practice hands', routes.practice.section.href({ section: 'hands' })],
          ['Open practice statistics', routes.practice.section.href({ section: 'stats' })],
        ],
      },
    ],
    grades: [
      { grade: 'best', label: 'Best', scoreHint: 'GTO 95%–100%', desc: 'A highest-EV or high-frequency action, or a match for the RNG target, with little to no EV loss.' },
      { grade: 'correct', label: 'Correct', scoreHint: 'GTO 80%–94%', desc: 'A valid branch of a mixed strategy, with a small EV cost.' },
      { grade: 'inaccuracy', label: 'Inaccuracy', scoreHint: 'GTO 60%–79%', desc: 'A minor frequency or EV difference. Compare related hands in the strategy matrix.' },
      { grade: 'mistake', label: 'Mistake', scoreHint: 'GTO 35%–59%', desc: 'A meaningful departure from the reference with measurable EV loss. Review this pot type.' },
      { grade: 'blunder', label: 'Blunder', scoreHint: 'GTO 0%–34%', desc: 'A major error, such as folding a clearly profitable hand. Save the hand and press Shift+S to study it.' },
    ],
    hotkeys: [
      { keys: ['1', '2', '3', '4'], action: 'Choose an action', detail: 'Select the first through fourth actions on the focused table.' },
      { keys: ['E'], action: 'Next hand', detail: 'Deal a new hand. Shortcuts are paused while typing or using a dialog.' },
      { keys: ['R'], action: 'Replay this hand', detail: 'Answer again with the same board, hole cards, and starting line.' },
      { keys: ['Shift', 'S'], action: 'Study this spot', detail: 'Open the strategy view with the current library, stack, board, and action line.' },
    ],
    concepts: [
      { badge: 'Review', title: 'Sessions, hands, and decisions', desc: 'Each practice session contains hands, and each hand contains individual decisions from preflop to river. Lists link between these views.' },
      { badge: 'Solver', title: 'GTO library and browser CFR', desc: 'Common decisions use the local GTO library. Custom boards, ranges, and less common lines can be solved in a browser worker.' },
      { badge: 'Storage', title: 'Local SQLite', desc: 'Drills, sessions, decisions, favorites, and statistics are saved under your local account.' },
    ],
  },
  analyze: {
    title: 'Hand History Analysis Guide',
    badge: 'Hand history imports, results, and GTO review',
    intro: 'Learn the replay and filters with a built-in example, then import your hands from sites such as PokerStars, GGPoker, and WPT.',
    returnLink: ['Back to hand analysis', routes.analyze.section.href({ section: 'hands' })],
    sections: [
      {
        title: 'Import a hand history and choose an analysis model',
        subtitle: 'Upload batches and input ranges',
        steps: [
          'Open the import panel and select a local PokerStars text file or a built-in example. Unsupported hands list the reason they cannot be scored.',
          'For model scoring, enter both players’ ranges for the relevant street. The tree, ranges, and recorded action line must support the decision.',
        ],
        links: [['Open uploads and batches', routes.analyze.section.href({ section: 'uploads' })]],
      },
      {
        title: 'Review the actions that were actually played',
        subtitle: 'Street-by-street replay and model comparison',
        steps: [
          'Filter the hands list and select a hand ID. Replay steps follow recorded actions and community cards, including cards dealt after an all-in.',
          'The replay estimates your showdown equity from the current board and uses random hole cards for unexposed opponents. Select a decision facing a bet to see the minimum equity required to call.',
          'Previous and next decision skip dealing, blinds, and pot collection. Recorded amounts and modeled frequencies and EV describe separate observations. Unmodeled actions carry no scored loss value.',
        ],
        links: [],
      },
      {
        title: 'Read actual results and model losses',
        subtitle: 'Results charts and saved filters',
        steps: [
          'Results totals use the actual settled hands. Model EV loss uses scored decisions. The two totals have different denominators.',
          'Save and reapply filters in Stats. Changing the upload or filters recalculates the results for the current sample.',
        ],
        links: [['Open analysis reports', routes.analyze.section.href({ section: 'reports' })]],
      },
    ],
  },
}
