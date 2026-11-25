import {createAssetServer} from 'remix/assets';
import {resolve} from 'node:path';

export const rootDir = resolve(import.meta.dir, '..');
export const assets = createAssetServer({
  basePath:'/assets',
  rootDir,
  allowFiles:['app/client/**/*.ts','app/client/**/*.tsx','app/client/study/turn-study.js', 'app/client/study/study-table.js',
    'app/client/practice/practice.js','app/client/analyze/analysis-stats.js','app/client/analyze/review-notes.js'],
  // The poker helpers already have a shared same-origin route on both servers.
  scripts:{external:['/poker.js']},
  allowPackages:['remix'],
  denyFiles:['**/*.test.*'],
});
