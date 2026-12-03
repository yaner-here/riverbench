import { del, get, patch, post, put, route } from 'remix/routes'
import type { GtoSpotQuery } from './data/public/gto-library-types.ts'

export const HAND_EXPORT_CHUNK_SIZE = 500

export function spotSolutionSearchParams(query: GtoSpotQuery): URLSearchParams {
  const params = new URLSearchParams({
    gametype: query.gametype,
    depth: query.depth,
    preflop_actions: query.preflopActions,
  })
  if (query.modelId) params.set('model_id', query.modelId)
  if (query.flopActions !== undefined) params.set('flop_actions', query.flopActions)
  if (query.turnActions !== undefined) params.set('turn_actions', query.turnActions)
  if (query.riverActions !== undefined) params.set('river_actions', query.riverActions)
  if (query.board !== undefined) params.set('board', query.board)
  params.set('history_spot', String(query.historySpot ?? 0))
  return params
}

export const routes = route({
  assets: get('/assets/*path'),
  home: get('/'),
  dashboard: get('/dashboard'),
  login: get('/login'),
  play: get('/play'),
  solutions: route('/solutions', {
    index: get('/'),
    section: get('/:section'),
    nested: get('/:section/:sub'),
  }),
  subscription: get('/subscription'),
  subscriptionTier: get('/subscription/tier-overview'),
  code: get('/code'),
  study: route('/study', {
    index: get('/'),
    strategy: get('/strategy'),
    section: get('/:section'),
  }),
  practice: route('/practice', {
    index: get('/'),
    sessionDetail: get('/sessions/:id'),
    section: get('/:section'),
  }),
  analyze: route('/analyze', {
    index: get('/'),
    v4Hands: get('/v4/hands/:tab'),
    v4Uploads: get('/v4/uploads'),
    v4UploadsAll: get('/v4/uploads/all'),
    reportsIndex: get('/reports'),
    reportsGroup: get('/reports/:group'),
    reportsStreet: get('/reports/:group/:street'),
    reportsStat: get('/reports/:group/:street/:stat'),
    section: get('/:section'),
  }),
  user: route('/user', {
    index: get('/'),
    section: get('/:section'),
  }),
  workbenchApi: route('/', {
    authLogin: post('/auth/login(/)'),
    authRegister: post('/auth/register(/)'),
    authLogout: post('/auth/logout(/)'),
    authMe: get('/auth/me(/)'),
    tokenRefresh: post('/token/refresh(/)'),
    accountSettingsGet: get('/account/settings(/)'),
    accountSettingsPut: put('/account/settings(/)'),
    accountsSettingsGet: get('/accounts/settings(/)'),
    accountsSettingsPatch: patch('/accounts/settings(/)'),
    serverTime: get('/core/server-time(/)'),
    subscriptionPlan: get('/payments/subscription-plan(/)'),
    redeemCode: post('/payments/redeem-code(/)'),
    gameModes: get('/game-modes(/)'),
    spotSolution: get('/solutions/spot-solution(/)'),
    fullTreePlan: post('/solutions/full-tree-plan(/)'),
    boardUsage: get('/solutions/board-usage(/)'),
    aggregatedReports: get('/solutions/aggregated-reports(/)'),
    savedSpotsList: get('/solutions/saved-spots(/)'),
    savedSpotsCreate: post('/solutions/saved-spots(/)'),
    savedSpotsDelete: del('/solutions/saved-spots/:id(/)'),
    practiceDrillsList: get('/poker/practice/drills(/)'),
    practiceDrillsCreate: post('/poker/practice/drills(/)'),
    practiceDrillsUpdate: patch('/poker/practice/drills/:id(/)'),
    practiceDrillsDelete: del('/poker/practice/drills/:id(/)'),
    practiceSessionsList: get('/poker/practice/sessions(/)'),
    practiceSessionsGet: get('/poker/practice/sessions/:id(/)'),
    practiceSessionsCreate: post('/poker/practice/sessions(/)'),
    practiceSessionsPatch: patch('/poker/practice/sessions(/)'),
    practiceTags: get('/poker/practice/tags(/)'),
    practiceHandsList: get('/poker/practice/practice-hands(/)'),
    practiceHandsCreate: post('/poker/practice/practice-hands(/)'),
    practiceHandsPatch: patch('/poker/practice/practice-hands(/)'),
    practiceHandsTotals: get('/poker/practice/practice-hands/totals(/)'),
    practiceHandsGet: get('/poker/practice/practice-hands/:id(/)'),
    rangeBuilderGet: get('/poker/practice/range-builder(/)'),
    rangeBuilderPost: post('/poker/practice/range-builder(/)'),
    rangeStrategiesList: get('/poker/practice/range-strategies(/)'),
    rangeStrategiesCreate: post('/poker/practice/range-strategies(/)'),
    rangeStrategiesUpdate: patch('/poker/practice/range-strategies/:id(/)'),
    savedFiltersList: get('/poker/saved-filters(/)'),
    savedFiltersCreate: post('/poker/saved-filters(/)'),
    savedFiltersDelete: del('/poker/saved-filters(/)'),
    availableShortcuts: get('/poker/shortcuts/available-shortcuts(/)'),
    hhUpload: post('/hand-history/upload(/)'),
    hhBatchesList: get('/hand-history/analysis-batches(/)'),
    hhBatchesDelete: del('/hand-history/analysis-batches(/)'),
    hhReportsColumns: get('/hand-history/reports/columns(/)'),
    hhHandsQuery: post('/hand-history/hands(/)'),
    hhHandsExport: post('/hand-history/hands/export(/)'),
    hhHandGet: get('/hand-history/hands/:id(/)'),
    hhHandsNote: patch('/hand-history/hands/note(/)'),
    hhHandsGrade: patch('/hand-history/hands/grade(/)'),
    hhHandsResults: post('/hand-history/hands/results(/)'),
    hhHandStatistics: post('/hand-history/hand-statistics(/)'),
    hhReports: post('/hand-history/reports(/)'),
    hhQuota: get('/hand-history/quota(/)'),
  }),
  decisionProfileApi: route('/', {
    identities: get('/hand-history/decision-profile/identities(/)'),
    train: post('/hand-history/decision-profile(/)'),
  }),
  api: route('/api', {
    health: get('/health'),
    solveTree: post('/solve-tree'),
    solveTurn: post('/solve-turn'),
    turnPosterior: post('/turn-posterior'),
    equity: post('/equity'),
    icm: post('/icm'),
  }),
})
