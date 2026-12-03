import { columnLabel } from './hand-columns.ts'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { analyzeCopy } from '../copy.ts'
import { analyzeFilterCopy } from '../filters/copy.ts'
import { analyzeReplayCopy, replayGradingProvenance } from '../replay/copy.ts'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { CardMini, GradeBadgeIcon } from '../../../../ui/public/icons.tsx'
import { TAG_COLORS, getTagColorInfo, type SortKey } from '../filters/filter-state.ts'
import { buildPracticeDeepLink, buildStudyDeepLink } from './deep-links.ts'
import { formatHandDate, toGradeBadgeKind } from './format.ts'
import { parseActionsByStreet, parseCardPairs, parseHandGrading } from '../replay/hand-replay.ts'
import type { HandColumnDef } from './hand-columns.ts'
import type { HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'

type HandsTableContentProps = {
  activeCols: HandColumnDef[]
  sortBy: SortKey
  cellPad: 'px-2.5 py-1.5 text-[11px]' | 'px-3 py-2.5 text-[12px]'
  onSort: (key: SortKey) => void
  sortDir: 'asc' | 'desc'
  loading: boolean
  rows: HandHistoryRecord[]
  importingDemo: boolean
  onImportDemo: () => void
  editingHandId: string | null
  onOpenReplay: (hand: HandHistoryRecord) => void
  editTagColor: string
  editTag: string
  editNote: string
  savingNote: boolean
  onToggleNoteEditor: (isEditing: boolean, r: HandHistoryRecord) => void
  onEditTagColorClick: (tc: { id: string; label: string; hex: string; }) => void
  onEditTagInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onEditNoteInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onSaveNote: (r: HandHistoryRecord) => Promise<void>
  onCancelNote: () => void
}

export function HandsTableContent(handle: Handle<HandsTableContentProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = analyzeCopy(locale)
    const filter = analyzeFilterCopy(locale)
    const replay = analyzeReplayCopy(locale)
    const {
      activeCols,
      sortBy,
      cellPad,
      onSort,
      sortDir,
      loading,
      rows,
      importingDemo,
      onImportDemo,
      editingHandId,
      onOpenReplay,
      editTagColor,
      editTag,
      editNote,
      savingNote,
      onToggleNoteEditor,
      onEditTagColorClick,
      onEditTagInput,
      onEditNoteInput,
      onSaveNote,
      onCancelNote,
    } = handle.props

    return (
      <div class="rw-data-table-wrap rounded-lg border border-white/10 bg-paper-elevation1 overflow-x-auto">
        <table class="rw-data-table w-full border-collapse">
          <thead>
            <tr class="border-b border-white/10 text-left text-[12px] text-text-secondary">
              {activeCols.map((col) => {
                const headerLabel = columnLabel(col, locale)
                const isSorted = sortBy === col.key
                return (
                  <th key={col.key} class={`${cellPad} font-semibold whitespace-nowrap`}>
                    {col.sortable ? (
                      <button
                        type="button"
                        class={`inline-flex items-center gap-1 hover:text-text-primary ${
                          isSorted ? 'text-primary-main' : ''
                        }`}
                        mix={on('click', () => onSort(col.key as SortKey))}
                      >
                        <span>{headerLabel}</span>
                        <span class="text-[10px]">
                          {isSorted ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </button>
                    ) : (
                      <span>{headerLabel}</span>
                    )}
                  </th>
                )
              })}
              <th class={`${cellPad} font-semibold whitespace-nowrap`}>{copy.actions}</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={activeCols.length + 1} class="px-4 py-10 text-center text-[13px] text-text-secondary">
                  {copy.loadingHands}
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={activeCols.length + 1} class="px-6 py-12 text-center">
                  <div class="mx-auto flex max-w-lg flex-col items-center gap-3">
                    <div class="text-[15px] font-semibold text-text-primary">{copy.noHands}</div>
                    <p class="text-[12px] text-text-secondary leading-relaxed">
                      {copy.handsStart}
                    </p>
                    <div class="mt-1 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        class="rw-btn rw-btn-md rw-btn-primary"
                        data-tst="hands-import-demo-btn"
                        disabled={importingDemo}
                        mix={on('click', () => onImportDemo())}
                      >
                        {importingDemo
                          ? copy.importingHands
                          : copy.importDemo}
                      </button>
                      <a
                        href="/analyze/uploads"
                        class="rw-btn rw-btn-md rw-btn-outline"
                      >
                        {copy.uploadHands}
                      </a>
                    </div>
                  </div>
                </td>
              </tr>
            ) : (
              rows.flatMap((r) => {
                const holePairs = parseCardPairs(r.holeCards)
                const boardPairs = parseCardPairs(r.board)
                const streetMap = parseActionsByStreet(r.actionsJson)
                const tagColorObj = getTagColorInfo(r.tagColor)
                const isEditing = editingHandId === r.id
                const studyHref = buildStudyDeepLink(r)
                const practiceHref = buildPracticeDeepLink(r)

                const mainRow = (
                  <tr
                    key={r.id}
                    data-tst={`hands-table-row-${r.id}`}
                    class="border-b border-white/5 hover:bg-paper-elevation3 transition-colors"
                  >
                    {activeCols.map((col) => {
                      switch (col.key) {
                        case 'playedAt':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                              {formatHandDate(r.playedAt)}
                            </td>
                          )
                        case 'format':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                              <span class="rounded-sm bg-paper-elevation4 px-1.5 py-0.5 text-[11px]">
                                {filter.formats[r.format] ?? r.format}
                              </span>
                            </td>
                          )
                        case 'site':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary`}>
                              {r.site}
                            </td>
                          )
                        case 'heroPos':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap font-semibold`}>
                              {r.heroPos}
                            </td>
                          )
                        case 'holeCards':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                              <span class="inline-flex gap-1">
                                {holePairs.map(([rk, st], k) => (
                                  <CardMini key={k} rank={rk} suit={st} />
                                ))}
                              </span>
                            </td>
                          )
                        case 'board':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                              {boardPairs.length ? (
                                <span class="inline-flex gap-1">
                                  {boardPairs.map(([rk, st], k) => (
                                    <CardMini key={k} rank={rk} suit={st} />
                                  ))}
                                </span>
                              ) : (
                                <span class="text-text-secondary">—</span>
                              )}
                            </td>
                          )
                        case 'potType':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                              {r.potType}
                            </td>
                          )
                        case 'preflop':
                        case 'flop':
                        case 'turn':
                        case 'river':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary`}>
                              {streetMap[col.key]}
                            </td>
                          )
                        case 'potBb':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                              {r.potBb.toFixed(1)}
                            </td>
                          )
                        case 'winLossBb':
                          return (
                            <td
                              key={col.key}
                              class={`${cellPad} whitespace-nowrap font-semibold tabular-nums`}
                              style={{
                                color: r.winLossBb < 0 ? 'var(--app-clr-mistake)' : 'var(--app-clr-best_move)',
                              }}
                            >
                              {r.winLossBb > 0 ? `+${r.winLossBb.toFixed(2)}` : r.winLossBb.toFixed(2)}
                            </td>
                          )
                        case 'evLossBb':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                              {r.evLossBb.toFixed(2)}
                            </td>
                          )
                        case 'evLossPct':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums text-text-secondary`}>
                              {r.evLossPct.toFixed(1)}%
                            </td>
                          )
                        case 'gtoResult': {
                          const grading = parseHandGrading(r.replayJson)
                          const sourceTag =
                            grading?.source === 'browser-cfr'
                              ? { text: 'CFR', cls: 'border-primary-main/40 bg-primary-main/15 text-primary-main' }
                              : grading?.source === 'native-cfr'
                                ? { text: replay.sourceBadges.native, cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' }
                                : grading?.source === 'heuristic-library' || grading?.source === 'sampled-mccfr'
                                  ? {
                                      text: grading.source === 'sampled-mccfr' ? replay.sourceBadges.sampled : replay.sourceBadges.heuristic,
                                      cls: 'border-white/15 bg-paper-elevation4 text-text-secondary',
                                    }
                                  : null
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                              <span class="inline-flex items-center gap-1.5">
                                <GradeBadgeIcon grade={toGradeBadgeKind(r.gtoResult)} />
                                <span class="text-[11px]">
                                  {r.gtoResult === 'unsolved' ? filter.states.unsolved : filter.grades[r.gtoResult]}
                                </span>
                                {sourceTag ? (
                                  <span
                                    title={replayGradingProvenance(grading, locale)}
                                    class={`rounded-xs border px-1 py-0.5 text-[9px] font-medium ${sourceTag.cls}`}
                                  >
                                    {sourceTag.text}
                                  </span>
                                ) : null}
                              </span>
                            </td>
                          )
                        }
                        case 'gtoScore':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap font-semibold tabular-nums text-primary-main`}>
                              {r.gtoScore.toFixed(0)}%
                            </td>
                          )
                        case 'freqDiffPct':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums text-text-secondary`}>
                              {r.freqDiffPct.toFixed(1)}%
                            </td>
                          )
                        case 'stakes':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary tabular-nums`}>
                              {r.stakes}
                            </td>
                          )
                        case 'rake':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary tabular-nums`}>
                              {r.rake}
                            </td>
                          )
                        case 'heroNickname':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary`}>
                              {r.heroNickname}
                            </td>
                          )
                        case 'effStackBb':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                              {r.effStackBb.toFixed(1)}
                            </td>
                          )
                        case 'playersCount':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                              {r.playersCount}
                            </td>
                          )
                        case 'tag':
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                              <button
                                type="button"
                                data-tst={`hands-row-note-btn-${r.id}`}
                                aria-expanded={isEditing}
                                class="inline-flex max-w-[140px] items-center gap-1.5 rounded-sm border border-white/10 bg-paper-elevation3 px-2 py-0.5 text-[11px] hover:border-primary-main"
                                mix={on('click', () => onToggleNoteEditor(isEditing, r))}
                              >
                                <span
                                  class="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white/20"
                                  style={{ backgroundColor: tagColorObj?.hex ?? 'transparent' }}
                                />
                                <span class="truncate text-text-secondary">
                                  {r.tag || r.note || copy.tagNote}
                                </span>
                              </button>
                            </td>
                          )
                        default:
                          return (
                            <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary`}>
                              —
                            </td>
                          )
                      }
                    })}

                    <td class={`${cellPad} whitespace-nowrap`}>
                      <div class="flex items-center gap-1.5">
                        <button
                          type="button"
                          class="rw-btn rw-btn-sm rw-btn-outline"
                          data-tst={`hands-table-row-replay-button-${r.id}`}
                          mix={on('click', () => onOpenReplay(r))}
                        >
                          {copy.replay}
                        </button>
                        {studyHref ? <a
                          href={studyHref}
                          data-tst="hands-table-row-study-button"
                          aria-label={copy.studyLink}
                          class="rw-btn rw-btn-sm rw-btn-secondary"
                        >
                          {copy.studyAction}
                        </a> : null}
                        {practiceHref ? <a
                          href={practiceHref}
                          data-tst="hands-table-row-practice-button"
                          aria-label={copy.practiceLink}
                          class="rw-btn rw-btn-sm rw-btn-secondary"
                        >
                          {copy.practiceAction}
                        </a> : null}
                      </div>
                    </td>
                  </tr>
                )

                if (!isEditing) return [mainRow]

                return [
                  mainRow,
                  <tr key={`${r.id}-editor`} class="border-b border-white/10 bg-paper-elevation3">
                    <td colSpan={activeCols.length + 1} class="px-4 py-3">
                      <div class="flex flex-wrap items-center gap-3">
                        <div class="flex items-center gap-1.5" role="group" aria-label={copy.tagColor}>
                          {TAG_COLORS.map((tc) => (
                            <button
                              key={tc.id}
                              type="button"
                              title={filter.tagColorNames[tc.id] ?? tc.label}
                              aria-label={replay.tagColor(filter.tagColorNames[tc.id] ?? tc.label)}
                              aria-pressed={editTagColor === tc.id}
                              class={`h-5 w-5 rounded-full border-2 ${
                                editTagColor === tc.id ? 'border-white scale-110' : 'border-transparent opacity-80'
                              }`}
                              style={{ backgroundColor: tc.hex }}
                              mix={on('click', () => onEditTagColorClick(tc))}
                            />
                          ))}
                        </div>
                        <input
                          type="text"
                          placeholder={copy.tagPlaceholder}
                          aria-label={copy.tagName}
                          value={editTag}
                          class="h-8 w-44 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                          mix={on('input', onEditTagInput)}
                        />
                        <input
                          type="text"
                          placeholder={copy.addNote}
                          aria-label={copy.editNote}
                          value={editNote}
                          class="h-8 min-w-[220px] flex-1 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                          mix={on('input', onEditNoteInput)}
                        />
                        <button
                          type="button"
                          class="rw-btn rw-btn-sm rw-btn-primary"
                          disabled={savingNote}
                          mix={on('click', () => onSaveNote(r))}
                        >
                          {savingNote ? copy.saving : copy.save}
                        </button>
                        <button
                          type="button"
                          class="rw-btn rw-btn-sm rw-btn-outline"
                          mix={on('click', onCancelNote)}
                        >
                          {copy.cancel}
                        </button>
                      </div>
                    </td>
                  </tr>,
                ]
              })
            )}
          </tbody>
        </table>
      </div>
    )
  }
}
