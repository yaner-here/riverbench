/** A preference for the optional shortcuts, never for matrix or native button navigation. */
export const replayArrowKeysKey='rw-v1-analyze-replay-arrow-keys';
export const replayArrowKeysTarget='[data-analyze-replay-arrow-keys]';
export const replayArrowKeysChange='workbench:analyze-replay-arrow-keys';

type ReadStore=Pick<Storage,'getItem'>;
type WriteStore=Pick<Storage,'setItem'>;

export function loadReplayArrowKeys(storage:ReadStore):boolean{
  return storage.getItem(replayArrowKeysKey)!=='off';
}

export function saveReplayArrowKeys(storage:WriteStore,enabled:boolean){
  storage.setItem(replayArrowKeysKey,enabled?'on':'off');
}

let inPagePreference:boolean|undefined;

export function currentReplayArrowKeys():boolean{
  if(inPagePreference!==undefined)return inPagePreference;
  try{return typeof window==='undefined'||loadReplayArrowKeys(window.localStorage);}
  catch{return true;}
}

/** Notify only mounted surfaces. Detached replays do not retain global listeners. */
export function applyReplayArrowKeys(enabled:boolean,{persist=true}={}):boolean{
  inPagePreference=enabled;
  let saved=false;
  if(persist)try{
    saveReplayArrowKeys(window.localStorage,enabled);
    saved=true;
  }catch{}
  if(typeof document!=='undefined'){
    for(const replay of Array.from(document.querySelectorAll(replayArrowKeysTarget))){
      replay.dispatchEvent(new CustomEvent(replayArrowKeysChange,{detail:enabled}));
    }
  }
  return saved;
}
