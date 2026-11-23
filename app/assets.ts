import {createAssetServer} from 'remix/assets';
import {resolve} from 'node:path';

export const rootDir = resolve(import.meta.dir, '..');
export const assets = createAssetServer({
  basePath:'/assets',
  rootDir,
  allowFiles:['app/client/**/*.ts','app/client/**/*.tsx'],
  allowPackages:['remix'],
  denyFiles:['**/*.test.*'],
});
