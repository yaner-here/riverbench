import type { LocaleCode } from '../../../ui/public/i18n/i18n.ts'

const zh = {
  csvFailed: '导出 CSV 失败，请稍后重试。',
  requestFailed: '请求失败',
  handFailed: '加载该手牌详情失败。',
  demoImported: (count: number, duplicates: number) =>
    `成功导入 ${count} 手多平台示例手牌（PokerStars / GGPoker / RiverBench）${duplicates > 0 ? `，已跳过 ${duplicates} 手重复` : ''}。`,
  demoDuplicates: (count: number) => `示例手牌已全部在分析库中（已跳过 ${count} 手重复）。`,
  demoFailed: (count: number, cause: string) =>
    (count > 0 ? `已导入 ${count} 手示例手牌，其余批次导入失败。` : '示例手牌导入失败。') + cause,
  batchImported: (filename: string, count: number, source: string, duplicates: number, pasted: boolean) =>
    `已${pasted ? '导入' : '上传'} ${filename}（${count} 手牌，来源 ${source}${duplicates > 0 ? `，跳过 ${duplicates} 手重复` : ''}）。`,
  uploadFailed: '上传文件失败。',
  parseFailed: '手牌解析失败。',
  batchDeleted: '已删除分析批次及关联手牌。',
  deleteFailed: '删除批次失败。',
  noPostflop: '该手牌未进入翻后决策节点，无法运行浏览器翻后 CFR。',
  solved: (score: string, evLoss: string) => `浏览器 CFR 实算完成：${score}%（EV 损失 ${evLoss} bb）。`,
  solveFailed: '浏览器 CFR 计算失败。',
  noHandsToSolve: '当前页没有待浏览器 CFR 精算的翻后手牌。',
  batchSolved: (count: number) => `已完成 ${count} 手牌的浏览器 Web Worker CFR 实算并保存。`,
  batchSolveFailed: '浏览器 CFR 批量计算中断。',
  saveNoteFailed: '保存笔记失败。',
  filterSaved: (name: string) => `已保存筛选方案「${name}」。`,
  saveFilterFailed: '保存筛选失败。',
  filterApplied: (name: string) => `已应用筛选「${name}」。`,
  invalidFilter: '该筛选配置格式无效。',
  newHands: '检测到新导入手牌，已自动刷新分析视图。',
}

const en: typeof zh = {
  csvFailed: 'Could not export the CSV file. Try again later.',
  requestFailed: 'Request failed',
  handFailed: 'Could not load the hand details.',
  demoImported: (count, duplicates) =>
    `Imported ${count} sample hands from PokerStars, GGPoker, and RiverBench${duplicates > 0 ? ` and skipped ${duplicates} duplicates` : ''}.`,
  demoDuplicates: (count) => `All sample hands are in the library. Skipped ${count} duplicates.`,
  demoFailed: (count, cause) =>
    (count > 0 ? `Imported ${count} sample hands. The remaining batches failed to import.` : 'Could not import sample hands.') + ` ${cause}`,
  batchImported: (filename, count, source, duplicates, pasted) =>
    `${pasted ? 'Imported' : 'Uploaded'} ${filename} with ${count} hands from ${source}${duplicates > 0 ? ` and skipped ${duplicates} duplicates` : ''}.`,
  uploadFailed: 'Could not upload the file.',
  parseFailed: 'Could not parse the hand history.',
  batchDeleted: 'Deleted the batch and its hands.',
  deleteFailed: 'Could not delete the batch.',
  noPostflop: 'Browser postflop CFR requires a postflop decision in this hand.',
  solved: (score, evLoss) => `Browser CFR completed with a ${score}% score and ${evLoss} bb EV loss.`,
  solveFailed: 'Browser CFR failed.',
  noHandsToSolve: 'There are no postflop hands to solve with browser CFR on this page.',
  batchSolved: (count) => `Solved and saved ${count} hands with browser Web Worker CFR.`,
  batchSolveFailed: 'Browser CFR stopped before it could finish the batch.',
  saveNoteFailed: 'Could not save the note.',
  filterSaved: (name) => `Saved “${name}”.`,
  saveFilterFailed: 'Could not save the filter.',
  filterApplied: (name) => `Applied “${name}”.`,
  invalidFilter: 'This saved filter is invalid.',
  newHands: 'New hands were imported and the analysis view was refreshed.',
}

export function analyzeStatusCopy(locale: LocaleCode) {
  return locale === 'zh' ? zh : en
}
