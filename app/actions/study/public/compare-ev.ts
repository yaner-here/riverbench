type HandEV={ev?:readonly (number|null)[]|null};
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
export function compareClassicComboEV(hand:HandEV){
  const a=hand.ev?.[0], b=hand.ev?.[1];
  const left=finite(a)?a:null, right=finite(b)?b:null;
  const rawDelta=left===null||right===null?null:right-left;
  const delta=finite(rawDelta)?rawDelta:null;
  return {left,right,delta};
}
export function formatClassicDelta(value:number|null){
  if(value===null)return '—';
  // The rendered precision, rather than positive/negative zero, drives the sign.
  const absolute=Math.abs(value).toFixed(3);
  return `${Number(absolute)===0?'':value<0?'−':'+'}${absolute} BB`;
}
