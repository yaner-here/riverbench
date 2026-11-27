import {cards,parseRange,cardText,handClass} from '../public/poker.js';
import {Arena,getGtoWasmSync,rankHandWasm,readLastWasmError} from '../public/wasm-solver.ts';
import {buildRiverTree} from './river-model.js';
import {parseOmahaRange} from './omaha-range.js';

export const version='river-tree-wasm-1';
const omahaVersion='omaha-river-tree-wasm-1';
const REACH=1e-15;
const LIMIT=80e6;
const mismatch=(u,v)=>u.a===v.a||u.a===v.b||u.b===v.a||u.b===v.b;

export function normalizeTree(input){
  return normalizeRiver(input,2);
}

function normalizeRiver(input,holeCount){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('需要河牌求解参数。');
  const board=cards(input.board);
  if(board.length!==5)throw Error('需输入五张河牌公共牌。');
  const {oop,ip}=input;
  if([oop,ip].some(x=>typeof x!=='string'||x.length>16000))throw Error('双方范围格式不合法。');
  const pot=Number(input.pot),stack=Number(input.stack),iterations=Number(input.iterations??1200),maxRaises=Number(input.maxRaises??1);
  const iterationLimit=holeCount===2?10_000:100_000;
  if(!Number.isInteger(iterations)||iterations<20||iterations>iterationLimit)throw Error('迭代数须为 20–'+iterationLimit+' 的整数。');
  const convert=(raw)=>{if(!Array.isArray(raw)||raw.length>5||raw.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<=0))throw Error('下注／加注尺寸各支持 0–5 个正数。');return [...new Set(raw)].sort((a,b)=>a-b);};
  const betSizes=convert(input.betSizes??[Math.min(stack,pot*.75)]),raiseSizes=convert(input.raiseSizes??[]);
  const rawLocks=input.locks??[];
  if(!Array.isArray(rawLocks)||rawLocks.length>64)throw Error('节点锁最多 64 项。');
  const locks=rawLocks.map(x=>{
    if(typeof x?.node!=='string'||!/^r(?:\.\d+)*$/.test(x.node)||!Array.isArray(x.frequencies)||x.frequencies.some(y=>typeof y!=='number'||!Number.isFinite(y)||y<0||y>1)||Math.abs(x.frequencies.reduce((a,b)=>a+b,0)-1)>1e-7)throw Error('锁定需指定节点和动作概率，各概率之和必须为 1。');
    let combo=x.combo??'*';
    if(combo!=='*'){const hs=cards(combo);if(hs.length!==holeCount)throw Error('锁定组合须指定 '+holeCount+' 张具体底牌，或 *。');combo=hs.sort((a,b)=>a-b).map(cardText).join('');}
    return {node:x.node,combo,frequencies:[...x.frequencies]};
  });
  const cfg={board:board.map(cardText).join(' '),pot,stack,betSizes,raiseSizes,maxRaises,oop:oop.trim(),ip:ip.trim(),iterations,locks};
  return holeCount===2?cfg:{...cfg,minBet:input.minBet??1};
}

export function solveTree(raw, {workLimit=LIMIT}={}){
  return solveRiver(raw,2,workLimit);
}

export function solveOmahaRiver(raw, variant, {workLimit=LIMIT}={}){
  if(variant!=='plo4'&&variant!=='plo5')throw Error('奥马哈河牌求解要求指定 plo4 或 plo5。');
  return solveRiver(raw,variant==='plo4'?4:5,workLimit);
}

function solveRiver(raw,holeCount,workLimit){
  if(!Number.isSafeInteger(workLimit)||workLimit<=0)throw Error('求解工作量上限必须为正整数。');
  const cfg=normalizeRiver(raw,holeCount), {pot,iterations,locks}=cfg;
  const omaha=holeCount!==2;
  const variant=omaha?(holeCount===4?'plo4':'plo5'):'nlhe';
  const tree=buildRiverTree(cfg,{potLimit:omaha,minBet:cfg.minBet}), board=cards(cfg.board);
  const ranges=[cfg.oop,cfg.ip].map(range=>omaha?parseOmahaRange(range,board,holeCount):parseRange(range,board));
  if(ranges.some(r=>!r.length))throw Error('双方至少需要一个未被公共牌阻断的组合。');
  const actionCount=tree.nodes.reduce((s,n)=>s+n.actions.length,0), work=ranges[0].length*ranges[1].length*Math.max(1,actionCount)*iterations;
  if(work>workLimit)throw Error('求解工作量超过 '+(workLimit/1e4)+' 万个组合×动作×迭代。请缩短范围、减少尺寸、加注层数或迭代次数。');

  const combo=omaha?h=>h.combo:h=>cardText(h.a)+cardText(h.b);
  const overlaps=omaha?(u,v)=>u.holes.some(card=>v.holes.includes(card)):mismatch;
  for(const range of ranges){const max=range.reduce((s,h)=>Math.max(s,h.w),0);for(const h of range)h.w/=max;}
  const wasm=getGtoWasmSync();
  const [A,B]=ranges, marks=ranges.map(range=>range.map(h=>rankHandWasm(variant,omaha?h.holes:[h.a,h.b],board,wasm)));
  const ds=[],aa=[],bb=[],ww=[];
  let W=0;
  for(let i=0;i<A.length;i++)for(let j=0;j<B.length;j++)if(!overlaps(A[i],B[j])){
    const w=A[i].w*B[j].w;if(!w)continue;
    aa.push(i);bb.push(j);ds.push(Math.sign(marks[0][i]-marks[1][j]));ww.push(w);W+=w;
  }
  if(!(W>0))throw Error('双方范围没有可同时发出的底牌。');
  const M=aa.length;
  const eq=[new Float64Array(A.length),new Float64Array(B.length)],eqw=[new Float64Array(A.length),new Float64Array(B.length)];
  for(let m=0;m<M;m++){ww[m]/=W;
    eq[0][aa[m]]+=ww[m]*(ds[m]+1)/2;eq[1][bb[m]]+=ww[m]*(1-ds[m])/2;
    eqw[0][aa[m]]+=ww[m];eqw[1][bb[m]]+=ww[m];}

  const indexes = new Map(tree.nodes.map((node, i) => [node.id, i]));
  const nodeMeta = [], investments = [], children = [];
  let totalHands = 0, totalCells = 0;
  const nodes = tree.nodes.map(node => {
    const { actor, actions, terminal, winner, invested } = node;
    const actionCount = actions.length;
    const terminalKind = terminal === 'fold' ? 1 : terminal === 'showdown' ? 2 : 0;
    // The ABI derives hand and cell offsets by scanning the tree in this order.
    nodeMeta.push(actor ?? -1, terminalKind, winner ?? -1, children.length, actionCount);
    investments.push(...invested);
    children.push(...actions.map(action => indexes.get(action.child)));
    if (actor == null) return node;
    const handOffset = totalHands, cellOffset = totalCells;
    totalHands += ranges[actor].length;
    totalCells += ranges[actor].length * actionCount;
    return { ...node, handOffset, cellOffset };
  });
  const frozenMask = new Uint8Array(totalHands), frozenProbs = new Float64Array(totalCells);
  for (const { node, combo: id, frequencies } of locks) {
    const n = nodes[indexes.get(node)];
    if (!n || n.actor == null || n.actions.length !== frequencies.length) {
      throw Error('锁定节点无效，或动作概率数量与节点动作数不一致：'+node);
    }
    const range = ranges[n.actor];
    const first = id === '*' ? 0 : range.findIndex(h => combo(h) === id);
    if (first === -1) throw Error('锁定组合不在此节点行动方的合法范围：'+id);
    const end = id === '*' ? range.length : first + 1;
    const sum = frequencies.reduce((s, p) => s+p, 0);
    const normalized = frequencies.map(p => p/sum);
    for (let i = first; i < end; i++) {
      frozenMask[n.handOffset + i] = 1;
      frozenProbs.set(normalized, n.cellOffset + i * n.actions.length);
    }
  }

  const { probabilities, evSums, actualReach, cfReach, scalars } = solvePackedRiver(wasm, {
    pot, iterations, rangeSizes: [A.length, B.length], aa, bb, ds, ww,
    nodeMeta, investments, nodeCount: nodes.length, root: indexes.get(tree.root), children, frozenMask, frozenProbs,
  });
  const [oopValue, nashConv, constrainedNashConv] = scalars;
  const out = nodes.map(n => {
    const { id, actor, invested, handOffset, cellOffset } = n;
    if (actor == null) {
      return { id, actor, invested, title: n.terminal === 'fold' ? '弃牌结算' : '摊牌结算', terminal: n.terminal, winner: n.winner, hands: [], actions: [] };
    }
    const actionCount = n.actions.length;
    const range = ranges[actor];
    const reach = actualReach.subarray(handOffset, handOffset + range.length).reduce((s, v) => s + v, 0);
    const totals = new Float64Array(actionCount);
    const hands = range.flatMap((h, i) => {
      const handIndex = handOffset + i;
      const w = actualReach[handIndex], cf = cfReach[handIndex];
      if (cf <= REACH) return [];
      const start = cellOffset + i * actionCount;
      const frequencies = Array.from(probabilities.subarray(start, start + actionCount));
      for (let k = 0; k < actionCount; k++) totals[k] += w * frequencies[k];
      return [{
        combo: combo(h), hand: omaha ? combo(h) : handClass(h.a, h.b), reach: w, frequencies,
        ev: Array.from(evSums.subarray(start, start + actionCount), value => value / cf),
        equity: eq[actor][i] / eqw[actor][i], locked: !!frozenMask[handIndex],
      }];
    });
    const title=(actor===0?'OOP':'IP')+' · '+(invested[1-actor]>invested[actor]?'面对 '+(invested[1-actor]-invested[actor]).toFixed(2).replace(/\.?0+$/,'')+' BB':'首次行动');
    return { id, actor, invested, title, reach, actions: n.actions.map((a, k) => ({ ...a, frequency: reach ? totals[k] / reach : null })), hands };
  });
  const provenance=omaha?'本地奥马哈河牌 CFR · 配置的限池下注树':'本地河牌 CFR · 配置的多尺寸下注树';
  const game=omaha?{variant}:{};
  return {version:omaha?omahaVersion:version,street:'river',provenance,...game,cfg,iterations,matchups:M,work,root:tree.root,nashConv,constrainedNashConv,oopValue,nodes:out};
}

function solvePackedRiver(wasm, {
  pot, iterations, rangeSizes, aa, bb, ds, ww, nodeMeta, investments, nodeCount, root, children, frozenMask, frozenProbs,
}) {
  const arena = new Arena(wasm);
  try {
    const totalHands = frozenMask.length, totalCells = frozenProbs.length;
    const probabilities = arena.allocEmptyF64(totalCells);
    const evSums = arena.allocEmptyF64(totalCells);
    const actualReach = arena.allocEmptyF64(totalHands);
    const cfReach = arena.allocEmptyF64(totalHands);
    const scalars = arena.allocEmptyF64(3);
    const status = wasm.gto_solve_river_tree(
      pot, iterations, rangeSizes[0], rangeSizes[1],
      arena.allocI32(aa), arena.allocI32(bb), arena.allocI8(ds), arena.allocF64(ww), aa.length,
      arena.allocI32(nodeMeta), arena.allocF64(investments), nodeCount, root, arena.allocI32(children),
      arena.allocU8(frozenMask), arena.allocF64(frozenProbs), probabilities, evSums, actualReach, cfReach, scalars,
    );
    if (status !== 0) throw new Error(readLastWasmError(wasm));
    return {
      probabilities: arena.readF64(probabilities, totalCells),
      evSums: arena.readF64(evSums, totalCells),
      actualReach: arena.readF64(actualReach, totalHands),
      cfReach: arena.readF64(cfReach, totalHands),
      scalars: arena.readF64(scalars, 3),
    };
  } finally {
    arena.freeAll();
  }
}
