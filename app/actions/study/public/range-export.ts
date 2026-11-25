type ComboWeight = { combo: string; reach: number };
type Poker = { cards: (text: string) => number[]; cardText: (card: number) => string };

/** The Study node already carries reach mass (including compatibility and previous
 * actions). Export it as-is, without renormalizing or treating it as strategy. */
export function classicRangeExport(
  hands: readonly ComboWeight[], board: string, {cards, cardText}: Poker,
): { text: string; count: number } {
  const empty={text:'',count:0};
  let blocked: Set<number>;
  try { blocked = new Set(cards(board)); } catch { return empty; }
  const rows=new Map<number,string>(), seen=new Set<number>();
  for(const {combo,reach} of hands){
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

/** No clipboard fallback API is assumed. The caller can select the text for manual copy. */
export async function copyClassicRange(text: string, clipboard?: Pick<Clipboard,'writeText'>): Promise<boolean> {
  if(!text||!clipboard)return false;
  try { await clipboard.writeText(text); return true; } catch { return false; }
}
