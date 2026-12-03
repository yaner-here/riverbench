import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'

type ComboWeight = { combo: string; weight: number };
type Poker = { cards: (text: string) => number[]; cardText: (card: number) => string };

/** Preserve the stored weight of each concrete combination when exporting a range. */
export function classicRangeExport(
  hands: readonly ComboWeight[], board: string, {cards, cardText}: Poker,
): { text: string; count: number } {
  const empty={text:'',count:0};
  let blocked: Set<number>;
  try { blocked = new Set(cards(board)); } catch { return empty; }
  const rows=new Map<number,string>(), seen=new Set<number>();
  for(const {combo,weight:reach} of hands){
    if(!Number.isFinite(reach)||reach<=0||reach>1)continue;
    let hole: number[];
    try { hole=cards(combo); } catch { continue; }
    if(hole.length!==2||hole.some(c=>!Number.isInteger(c)||c<0||c>=52||blocked.has(c)))continue;
    const [a,b]=hole.toSorted((x,y)=>x-y), key=a*52+b;
    if(a===b)continue;
    if(seen.has(key)){rows.delete(key);continue;}
    seen.add(key);
    rows.set(key,`${cardText(a)}${cardText(b)}:${Number(reach.toPrecision(12))}`);
  }
  return {text:[...rows.keys()].sort((a,b)=>a-b).map(key=>rows.get(key)).join(', '),count:rows.size};
}

export function studyRangeExport(
  spot: Pick<SpotSolutionModel, 'combos' | 'matrix'>, board: string, poker: Poker, actionCode?: string,
): { text: string; count: number; source: 'combos' | 'classes' } {
  const weights = actionCode === undefined ? spot.combos : spot.combos.map(({ combo, weight, probs }) => ({
    combo,
    weight: weight * (probs[actionCode] ?? 0),
  }))
  const out = classicRangeExport(weights, board, poker)
  if (out.count > 0 || (actionCode !== undefined && spot.combos.length > 0)) {
    return { ...out, source: 'combos' }
  }

  const classes = Object.values(spot.matrix).flatMap((cell) => {
    const weight = cell.reach * (actionCode === undefined ? 1 : cell.probs[actionCode] ?? 0)
    return weight > 0 ? [`${cell.hand}:${Number(weight.toPrecision(12))}`] : []
  })
  return { text: classes.join(', '), count: classes.length, source: 'classes' }
}

/** No clipboard fallback API is assumed. The caller can select the text for manual copy. */
export async function copyClassicRange(text: string, clipboard?: Pick<Clipboard,'writeText'>): Promise<boolean> {
  if(!text||!clipboard)return false;
  try { await clipboard.writeText(text); return true; } catch { return false; }
}
