import {get, post, route} from 'remix/routes';

export const routes=route({
  pages:{
    home:get('/'),
    play:get('/play'),
    study:get('/study'),
    studySection:get('/study/:section'),
    practice:get('/practice'),
    practiceSection:get('/practice/:section'),
    analyze:get('/analyze'),
    analyzeSection:get('/analyze/:section'),
    tools:get('/tools'),
  },
  api:route('/api',{
    health:get('/health'),
    analyzerSample:get('/analyze-sample'),
    solve:post('/solve'),
    solveTree:post('/solve-tree'),
    solveTurn:post('/solve-turn'),
    solveFlopSample:post('/solve-flop-sample'),
    turnPosterior:post('/turn-posterior'),
    study:post('/study'),
    analyze:post('/analyze'),
    equity:post('/equity'),
    icm:post('/icm'),
  }),
  assets:{
    styles:get('/assets/workbench.css'),
    module:get('/assets/*path'),
    poker:get('/poker.js'),
    history:get('/history.js'),
  },
});
