// Offline replay parser for the English PokerStars text format. This module does
// not map decisions to an equilibrium strategy or estimate EV.
const LIMIT = 10_000_000;
const MAX_LINES = 400_000;
const MAX_HANDS = 5_000;
const HEADER = /^PokerStars (?:Zoom )?(?:Hand|Game) #([\w-]+):\s*(.*)$/i;
const ANY_POKERSTARS = /^PokerStars\s+.*?\b(?:Hand|Game)\s+#/i;
const POS_NUMBER = '([\\d]{1,12}(?:[,][\\d]{3})*(?:\\.[\\d]{1,8})?)';
const AMOUNT = '[\\$€£]?' + POS_NUMBER;
const currencyOf = s => s.includes('€') ? 'EUR' : s.includes('£') ? 'GBP' : s.includes('$') ? 'USD' : null;
const amount = s => {
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) && n <= Number.MAX_SAFE_INTEGER ? n : NaN;
};
const blinds = new RegExp('\\(\\s*(' + AMOUNT + ')\\s*\\/\\s*(' + AMOUNT + ')(?:\\s+([A-Z]{3}))?\\s*\\)', 'i');
const streetNames = { 'HOLE CARDS':'preflop', FLOP:'flop', TURN:'turn', RIVER:'river', 'SHOW DOWN':'showdown', SHOWDOWN:'showdown', SUMMARY:'summary' };
const streetOrder = ['preflop', 'flop', 'turn', 'river', 'showdown', 'summary'];
const boardSize = {flop:3, turn:4, river:5};
const actionsWithAmount = {
  calls: new RegExp('^' + AMOUNT + '$'),
  bets: new RegExp('^' + AMOUNT + '$'),
  raises: new RegExp('^' + AMOUNT + '\\s+to\\s+' + AMOUNT + '$'),
  'posts small blind': new RegExp('^' + AMOUNT + '$'),
  'posts big blind': new RegExp('^' + AMOUNT + '$'),
  'posts the ante': new RegExp('^' + AMOUNT + '$'),
  'posts small & big blinds': new RegExp('^' + AMOUNT + '$'),
};
const actionType = {calls:'call', bets:'bet', checks:'check', folds:'fold', raises:'raise',
  'posts small blind':'small-blind', 'posts big blind':'big-blind', 'posts the ante':'ante',
  'posts small & big blinds':'dead-blind', shows:'show', mucks:'muck', "doesn't show hand":'muck'};
const straddlePost = new RegExp('^(.+): (?:posts (?:(?:a|the) )?straddle|straddles) ' + AMOUNT + '$', 'i');
const takeAction = /^(.*): (posts small & big blinds|posts small blind|posts big blind|posts the ante|doesn't show hand|calls|bets|raises|checks|folds|shows|mucks)(?: (.*))?$/;
const collect = new RegExp('^(.+) collected ' + AMOUNT + ' from (?:main |side )?pot(?:-\\d+)?$');
const refund = new RegExp('^Uncalled bet \\(' + AMOUNT + '\\) returned to (.+)$');
const chips = /^(.*?)(?:\s+and is all-in)?$/i;
const warn = (hand, lineNo, msg) => {
  if (hand.warnings.length < 30) hand.warnings.push(`第 ${lineNo} 行：${msg}`);
  else if (hand.warnings.length === 30) hand.warnings.push('其余牌谱警告已省略。');
};
function parseCardText(text) {
  const chunks = text.trim().split(/\s+/);
  if (!text.trim() || chunks.some(c => !/^(?:[2-9TJQKA]|10)[shdc]$/i.test(c))) return null;
  const cards = chunks.map(c => c.slice(0,-1).toUpperCase().replace(/^10$/, 'T') + c.at(-1).toLowerCase());
  return new Set(cards).size === cards.length ? cards : null;
}
function bracketCards(line) {
  const groups = [...line.matchAll(/\[([^\]]*)\]/g)];
  return groups.length ? parseCardText(groups.map(g => g[1]).join(' ')) : null;
}
function setBoard(hand, next, wanted, lineNo) {
  if (!next || next.length !== wanted || next.length < hand.board.length ||
      hand.board.some((c,i) => c !== next[i]) || hand.hole.some(c=>next.includes(c))) {
    warn(hand, lineNo, '公共牌有重复、数量不符、与先前街道冲突或与底牌重合；忽略该牌面。');
    return;
  }
  hand.board = next;
}
function event(street, player, type, amount = null, to = null, allIn = false) {
  return {street, player, type, amount, to, allIn};
}
export function parseStraddlePost(line) {
  const match = line.match(straddlePost);
  if (!match) return null;
  const chips = amount(match[2]);
  return chips > 0 ? event('preflop', match[1], 'straddle', chips) : null;
}
// Only use the explicit timestamp after the last rules separator. PokerStars
// can append a bracketed second timezone; the primary recorded value wins.
// Keep wall time and the literal zone separate (no browser timezone conversion).
function recordedHandTime(rules) {
  const m=rules.match(/\s+-\s+(\d{4})\/(\d{2})\/(\d{2})(?:\s+(\d{2}):(\d{2}):(\d{2})(?:\s*(Z|[A-Z]{2,5}|[+-]\d{2}:?\d{2}))?)?(?:\s+\[\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}(?: [A-Z]{2,5})?\])?$/);
  if (!m) return null;
  const [,y,mo,d,h,mn,s,zone]=m;
  const year=+y, month=+mo, day=+d;
  const leap=year%4===0&&(year%100!==0||year%400===0);
  const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  if (!year||month<1||month>12||day<1||day>days[month-1]) return null;
  if (h!==undefined&&(+h>23||+mn>59||+s>59)) return null;
  if (zone&&/^[+-]/.test(zone)) {
    const hh=+zone.slice(1,3),mm=+zone.slice(-2);
    if (hh>14||mm>59||(hh===14&&mm)) return null;
  }
  return {
    date:y+'/'+mo+'/'+d,
    time:h===undefined?null:h+':'+mn+':'+s,
    zone:zone??null,
  };
}
function omahaHoleCount(rules) {
  const isPotLimitOmaha = /\bplo(?:[ -]?[45])?\b/i.test(rules) ||
    (/\bomaha(?:[ -]?[45])?\b/i.test(rules) && /\bpot[ -]limit\b/i.test(rules));
  if (!isPotLimitOmaha || /\b(?:hi[ /-]?lo|high[ /-]?low|h\/l|8[ -]or[ -]better)\b/i.test(rules)) return 2;
  return /\b(?:(?:5|five)[ -]card[ -]omaha|(?:omaha|plo)[ -]?5)\b/i.test(rules) ? 5 : 4;
}

function newHand(header, lineNo) {
  const [, id, rules] = header, sb = blinds.exec(rules);
  const stakes = sb ? {smallBlind:amount(sb[2]), bigBlind:amount(sb[4]), currency:sb[5]?.toUpperCase() ?? currencyOf(sb[1]+sb[3])} : null;
  const recordedAt=recordedHandTime(rules);
  const holeCount = omahaHoleCount(rules);
  const hand = {id, stakes, hero:null, hole:[], board:[], actions:[], warnings:[], holeCount, ...(recordedAt?{recordedAt}:{})};
  if (holeCount === 2 && !/hold['’]?em.*no limit/i.test(rules)) warn(hand, lineNo, '非标准无限注德州扑克标题；仍尝试解析通用记录。');
  if (!stakes || !(stakes.smallBlind > 0 && stakes.bigBlind >= stakes.smallBlind)) {
    hand.stakes = null;
    warn(hand, lineNo, '未识别有效的盲注。');
  }
  return hand;
}
/**
 * Parses pasted text. Hands do not share street state. amounts are as displayed
 * by the source (raises record the increment and the raise-to separately).
 * Chip/currency amounts are not converted to BB or used to reconstruct pots.
 * The optional admission callback gives the scorer the 1-based line of the
 * exact accepted source block without exposing source offsets on the replay.
 */
/** @param {(id: string, startLine: number) => string} [identifyHand] */
export function parseHistory(text, onAdmit, identifyHand) {
  if (typeof text !== 'string') throw new TypeError('请提供文本牌谱。');
  if (text.length > LIMIT) throw new RangeError('单次最多导入 1000 万字符。');
  const input = text.replace(/^\uFEFF/, '');
  const lines = input.split(/\r\n?|\n/);
  if (lines.length > MAX_LINES) throw new RangeError('单次最多导入 40 万行。');
  const hands = [], warnings = [], seen = new Set(), candidates = new Set();
  let hand = null, handKey, street, unfinished = false, skippedHeader = 0, noReplay = 0, duplicate = 0;
  const close = () => {
    if (!hand) return;
    if (unfinished) warn(hand, hand.start, '未找到 SUMMARY 段，记录可能被截断。');
    if (!hand.hero) warn(hand, hand.start, '未找到 Dealt to 行，不能标识 Hero。');
    // Check against the final validated board and known hero cards. A later
    // conflicting explicit reveal does not overwrite an earlier legal one.
    const taken=new Set([...hand.board,...hand.hole]), revealed=new Set();
    for(const action of hand.actions){
      if(!action.shownCards)continue;
      if(action.player===hand.hero||revealed.has(action.player)||action.shownCards.some(c=>taken.has(c))){
        delete action.shownCards;continue;
      }
      revealed.add(action.player);action.shownCards.forEach(c=>taken.add(c));
    }
    const start = hand.start;
    delete hand.start;
    delete hand.holeCount;
    // A header, stacks or a summary label alone cannot replace a replayable batch.
    if (hand.actions.length || hand.hole.length || hand.board.length) {
      hands.push(hand); seen.add(handKey);
      onAdmit?.(hand.id,start);
    } else noReplay++;
    hand = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const h = line.match(HEADER);
    const ln = i+1;
    if (h || ANY_POKERSTARS.test(line)) {
      close();
      if (!h) { skippedHeader++; continue; }
      handKey = identifyHand?.(h[1], ln) ?? h[1];
      if (seen.has(handKey)) { duplicate++; continue; }
      if (!candidates.has(handKey) && candidates.size >= MAX_HANDS) throw new RangeError('单次最多导入 5000 手牌。');
      candidates.add(handKey);
      hand = newHand(h, ln);
      hand.start = ln;
      street = 'preflop'; unfinished = true;
      continue;
    }
    if (!hand) continue;
    const section = line.match(/^\*{3} ([A-Z ]+) \*{3}/);
    if (section) {
      const next = streetNames[section[1]];
      if (!next) { warn(hand, ln, '未识别的街道标记；停止读取本手剩余内容。'); close(); continue; }
      if (streetOrder.indexOf(next) < streetOrder.indexOf(street)) {
        warn(hand, ln, '街道顺序倒退；停止读取本手剩余内容。'); close(); continue;
      }
      street = next;
      if (street === 'summary') unfinished = false;
      if (boardSize[street]) setBoard(hand, bracketCards(line), boardSize[street], ln);
      continue;
    }
    if (street === 'summary') {
      if (/^Board\s+\[/.test(line)) {
        const next = bracketCards(line);
        if (next?.length >= 3 && next.length <= 5) setBoard(hand,next,next.length,ln);
        else warn(hand, ln, '摘要中的公共牌无效。');
      }
      continue;
    }
    const dealt = line.match(/^Dealt to (.+?) \[(.*)\]$/);
    if (dealt) {
      const hole = parseCardText(dealt[2]);
      if (!hole || hole.length!==hand.holeCount || hole.some(c=>hand.board.includes(c)) || hand.hero) {
        warn(hand, ln, '不支持重复的 Dealt to 行或无效底牌；此行忽略。');
      } else {
        hand.hero = dealt[1]; hand.hole = hole;
      }
      continue;
    }
    const won = line.match(collect);
    if (won) {
      if (Number.isFinite(amount(won[2]))) hand.actions.push(event(street, won[1], 'collect', amount(won[2])));
      else warn(hand, ln, '收池金额无法识别。');
      continue;
    }
    const returned = line.match(refund);
    if (returned) {
      if (Number.isFinite(amount(returned[1]))) hand.actions.push(event(street, returned[2], 'refund', amount(returned[1])));
      else warn(hand, ln, '退回金额无法识别。');
      continue;
    }
    const straddle = street === 'preflop' ? parseStraddlePost(line) : null;
    if (straddle) {
      hand.actions.push(straddle);
      continue;
    }
    const act = line.match(takeAction);
    if (act) {
      const [, player, verb, raw=''] = act;
      const allIn = / and is all-in$/i.test(raw);
      const value = raw.match(chips)[1];
      const a = actionsWithAmount[verb]?.exec(value);
      if (actionsWithAmount[verb] && (!a || !(amount(a[1])>=0) || (a[2] && !(amount(a[2]) >= amount(a[1]))))) {
        warn(hand, ln, '下注或加注金额无法识别；忽略该行动。'); continue;
      }
      if ((verb === 'checks' || verb === 'folds') && raw) {
        warn(hand, ln, '过牌或弃牌行动的文本格式无法识别。'); continue;
      }
      const action=event(street, player, actionType[verb], a ? amount(a[1]) : null, a?.[2] ? amount(a[2]) : null, allIn);
      if(street==='showdown'&&verb==='shows'){
        const token=raw.match(/^\[([^\]]+)\](?:\s+\([^()]*\))?$/);
        const shown=token?parseCardText(token[1]):null;
        if(shown?.length===hand.holeCount)action.shownCards=shown;
      }
      hand.actions.push(action);
    } else if (/^(?:Uncalled bet|Dealt to)\b/.test(line) || /: (?:posts|calls|bets|raises)\b/.test(line)) {
      warn(hand, ln, '以下类别的记录不支持此语法：发牌、退款或下注。');
    }
  }
  close();
  if (duplicate) warnings.push(`跳过 ${duplicate} 个重复牌谱编号。`);
  if (skippedHeader) warnings.push(`跳过 ${skippedHeader} 手无法识别标题的记录。`);
  if (noReplay) warnings.push(`跳过 ${noReplay} 手没有可回放动作或有效牌面的记录。`);
  if (!hands.length && !noReplay) warnings.push('未识别到英文 PokerStars 牌谱标题，例如 PokerStars Hand #123:。');
  let actionCount=0, heroActionCount=0;
  for(const h of hands) { actionCount += h.actions.length; heroActionCount += h.actions.filter(a=>a.player===h.hero).length; }
  return {hands, warnings, summary:{handCount:hands.length, actionCount, heroActionCount, duplicateCount:duplicate,skippedHeaderCount:skippedHeader,nonReplayableCount:noReplay}};
}
