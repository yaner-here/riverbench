import { get, post, route } from 'remix/routes'

export const routes = route({
  assets: get('/assets/*path'),
  home: get('/'),
  play: get('/play'),
  study: route('/study', {
    index: get('/'),
    section: get('/:section'),
  }),
  practice: route('/practice', {
    index: get('/'),
    section: get('/:section'),
  }),
  analyze: route('/analyze', {
    index: get('/'),
    section: get('/:section'),
  }),
  user: route('/user', {
    index: get('/'),
    section: get('/:section'),
  }),
  tools: route('/tools', {
    index: get('/'),
    equity: post('/equity'),
    icm: post('/icm'),
  }),
  api: route('/api', {
    health: get('/health'),
    analyzerSample: get('/analyze-sample'),
    solve: post('/solve'),
    solveTree: post('/solve-tree'),
    solveTurn: post('/solve-turn'),
    solveFlopSample: post('/solve-flop-sample'),
    turnPosterior: post('/turn-posterior'),
    study: post('/study'),
    analyze: post('/analyze'),
    equity: post('/equity'),
    icm: post('/icm'),
  }),
})
