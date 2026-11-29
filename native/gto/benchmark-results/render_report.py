from pathlib import Path
import collections, csv, json, math, statistics, sys
from html import escape as esc
from fractions import Fraction as F
from datetime import datetime
from zoneinfo import ZoneInfo
P=Path(__file__).resolve().parent
read=lambda f:json.loads((P/f).read_text())
rows=read('runs.json'); fix=read('fixed-budget.json'); rep=read('retries.json');cap=read('near-cap.json')
ind=read('independent.json')
modes=[('solve','cfr'),('solve','cfr_plus'),('solve','dcfr'),('compact','cfr_plus'),('compact','dcfr')]
labels={'cfr':'CFR','cfr_plus':'CFR+','dcfr':'DCFR'}
stages=['翻前','翻牌','转牌','河牌']
lab=lambda m,a:('全树' if m=='solve' else 'Compact')+' '+labels[a]
med=statistics.median
def pct(v,q):
    v=sorted(v);at=(len(v)-1)*q;return v[math.floor(at)]*(1-at%1)+v[math.ceil(at)]*(at%1)
def fmt(n):
    if n==0:return '0'
    if abs(n)<.00005:return f'{n:.2e}'
    if abs(n)>=100:return f'{n:,.2f}'
    return f'{n:.4f}'.rstrip('0').rstrip('.')
def tbl(h,r):
    return '<div class="scroll"><table><thead><tr>'+''.join('<th>'+esc(str(x))+'</th>' for x in h)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+esc(str(x))+'</td>' for x in row)+'</tr>' for row in r)+'</tbody></table></div>'
def par(s):return '<p>'+esc(s)+'</p>'
def title(s):return '<h2>'+esc(s)+'</h2>'
def key(r):return r['id'],r['mode'],r['algorithm']
by={key(r):r for r in rows};retry=collections.defaultdict(list)
for r in rep+cap:retry[key(r)].append(r)
assert len(rows)==434 and len(by)==434 and len({r['id'] for r in rows})==118
assert all(len(r['cli_ms'])==len(r['kernel_ms'])==3 for r in rows)
failed=[r for r in rows if r['failed']]
passed_again=sum(any(not s.get('error') and not s['failed'] for s in retry[key(r)]) for r in failed)
now='2026-11-29'
body='<header><p class="eyebrow">RiverBench　/　C++17</p><h1>GTO Solver 测试报告</h1>'+par(f'{now}　·　118 个独立局面　·　四条街　·　三种算法')+'</header>'
body+=title('结论')+par(f'在输入文件自带的迭代数下，434 个适用组合全部输出了策略，{434-len(failed)} 个达到精度门槛，{len(failed)} 个超限。保持原模型、门槛和工作预算，加轮复测后其中 {passed_again} 个达到门槛。默认结果与复测结果分别保留。')+par('算法比较采用原始公开模型。hidden-hand-best-response 保留题目指定的先手锁，其余可行动信息集自由求解。另有七组严格均衡证书，用于独立核对 EV 和最佳响应的计算。')
body+=title('六人桌如何查每手牌的决策')+par('在六人翻前 3-bet 实例 6p-weighted-3bet 中，UTG 开到 6，下一位加到 16，CO 跟注、BTN 弃牌、SB 跟注、BB 弃牌。回放确定底池为 56，轮到 UTG 补 10 或弃牌。在给定的加权范围、六张候选公共牌、后续街过牌的模型中，手算得到 A♠A♥ 应跟，5♥5♠ 应弃。CFR+ 默认 256 轮的 NashConv 为 0.000223 筹码。下面的 EV 从手牌开始计入之前的投入。')+tbl(['UTG 底牌','弃牌概率','跟注概率','弃牌 EV','跟注 EV'],[['A♠A♥','0.0015%','99.9985%','−6','+13.3333'],['5♥5♠','99.9985%','0.0015%','−6','−16']])+par('replay 校验行动顺序和筹码状态。单独求当前节点需给定每个座位此时的范围与权重。另一种查法是求解含此前分支的起始博弈，再按完整历史、行动者和具体花色组合过滤 strategy。此前行动必须位于配置的下注树中，策略质量随节点的到达概率和迭代数变化。')
body+=par((P/'combo-summary.txt').read_text().strip())
body+=title('局面按桌上人数和当前街分布')
spots=[r for r in rows if r['mode']=='solve' and r['algorithm']=='cfr_plus']
body+=tbl(['桌上座位数']+stages+['合计'],[[n]+[sum(len(r['ev'])==n and r['stage']==st for r in spots) for st in stages]+[sum(len(r['ev'])==n for r in spots)] for n in sorted({len(r['ev']) for r in spots})])
body+=par('在 2 至 8 人桌的每个人数与每条街上，各有三条固定行动线。翻前包括面对开池、面对 3-bet 和面对 4-bet；翻后包括过牌加注、领打后面对加注、过牌加注后遭再加注。随附 math-oracles/ 逐题给出 118 道题的牌谱、起点和手算预期。')
body+=title('算法与牌局阶段')+par('每格先独立测每题三次、取中位数，再跨题统计。ΔEV 指各座位与题册所给精确均衡 EV 的最大绝对差，NashConv 指所有玩家单方最佳响应能够增加的收益之和。两者均用筹码。最后两列为端到端 CLI 时间。')
summ=[]
for m,a in modes:
 for stage in stages:
    rr=[r for r in rows if (m,a,stage)==(r['mode'],r['algorithm'],r['stage'])]
    if not rr:summ.append([lab(m,a),stage,'不适用']+['—']*8);continue
    nc=[r['nashconv'] for r in rr];er=[r['ev_error'] for r in rr];ks=[med(r['kernel_ms']) for r in rr];ts=[med(r['cli_ms']) for r in rr]
    summ.append([lab(m,a),stage,f'{sum(not r["failed"] for r in rr)}/{len(rr)}',fmt(med(er)),fmt(max(er)),fmt(med(nc)),fmt(max(nc)),fmt(med(ks)),fmt(pct(ks,.95)),fmt(med(ts)),fmt(pct(ts,.95))])
body+=tbl(['模式 / 算法','决策点','达标 / 总数','ΔEV P50','ΔEV 最大','NashConv P50','NashConv 最大','内核 P50 ms','内核 P95 ms','CLI P50 ms','CLI P95 ms'],summ)
body+=par('Compact 支持恰好两名未弃牌玩家的翻后局面，其四街分母为 0、10、10、20；全树四街分母为 29、23、25、41。桌上人数包括已弃牌、已全下座位。')
families=list(dict.fromkeys(r['family'] for r in sorted(rows,key=lambda r:r['family'])))
distribution=[]
for fam in families:
    row=[fam]
    for m,a in modes:
        rr=[r for r in rows if (m,a,fam)==(r['mode'],r['algorithm'],r['family'])]
        row.append(f'{sum(not r["failed"] for r in rr)}/{len(rr)}' if rr else '—')
    distribution.append(row)
body+=title('按题组观察准确性')+tbl(['题组']+[lab(*m) for m in modes],distribution)
body+=par('84 个固定底牌局面由三类行动模板展开。限定牌堆和尺寸使多数题的最优动作容易确定，耗时与常见全范围实战求解不能直接换算。7 个真正带加权范围的跨街局面另列于下。')
body+=tbl(['跨街加权局面','底池']+[labels[a]+' NashConv' for a in ('cfr','cfr_plus','dcfr')],[[id,next(r['pot'] for r in rows if r['id']==id)]+[fmt(by[id,'solve',a]['nashconv']) for a in ('cfr','cfr_plus','dcfr')] for id in sorted({r['id'] for r in rows if r['family']=='七条加权长线'})])
paired=[]
for a in ('cfr_plus','dcfr'):
    twins=[(r,by[r['id'],'solve',a]) for r in rows if r['mode']=='compact' and r['algorithm']==a]
    maxev=max(abs(e-v) for r,b in twins for e,v in zip(r['ev'],b['ev']))
    maxnc=max(abs(r['nashconv']-b['nashconv']) for r,b in twins)
    speed=med(med(b['kernel_ms'])/med(r['kernel_ms']) for r,b in twins)
    paired.append([labels[a],len(twins),fmt(maxev),fmt(maxnc),f'{speed:.3f}×'])
body+=title('相同输入下的 Compact 与全树')+tbl(['算法','同模型成对样本','最大 EV 差','最大 NashConv 差','全树时间 / Compact 时间（逐对比值的中位数）'],paired)
body+=title('固定迭代数下的时间与精度')+par('另选每条街一例，在 32、256、2,048 三个相同迭代档位重复运行全树算法。每格依次给出 NashConv（筹码）与内核中位耗时（毫秒），用于观察同一个模型上加轮的成本及收益。')
fixed_table=[]
for stage in stages:
    fs=[r for r in fix if r['stage']==stage]
    for n in (32,256,2048):
        rr=[r for r in fs if r['iterations']==n]
        fixed_table.append([stage,rr[0]['id'],n]+[fmt(s['nashconv'])+' / '+fmt(med(s['kernel_ms'])) for a in ('cfr','cfr_plus','dcfr') for s in rr if s['algorithm']==a])
body+=tbl(['街','样例','轮数','CFR · 筹码 / ms','CFR+ · 筹码 / ms','DCFR · 筹码 / ms'],fixed_table)
body+=title('最慢局面与加轮复测')+tbl(['默认内核时间最慢的五项','算法','迭代','节点数','内核中位 ms','CLI 中位 ms'],[[r['id'],lab(r['mode'],r['algorithm']),r['iterations'],r['nodes'],fmt(med(r['kernel_ms'])),fmt(med(r['cli_ms']))] for r in sorted(rows,key=lambda x:-med(x['kernel_ms']))[:5]])
body+=par('下表的“达标”指在实际尝试的迭代档位达标；没有测量每个整数迭代数。误差随迭代数可能波动。若请求的档位超出模型原有工作预算，该次运行保留报错；有预算内的补测时也一起保留。')
fr=[]
for r in sorted(failed,key=lambda x:(-x['nashconv'],x['id'])):
    tried=sorted(retry[key(r)],key=lambda x:x['requested_iterations']);ok=next((v for v in tried if not v.get('error') and not v['failed']),None)
    fr.append([r['id'],lab(r['mode'],r['algorithm']),r['iterations'],fmt(r['ev_error']),fmt(r['nashconv']),', '.join(r['failed']), '；'.join(f"{t['requested_iterations']}轮 "+('预算超限' if t.get('error') else (fmt(t['nashconv'])+(' ✓' if not t['failed'] else ' ✗'))) for t in tried) or '无', '达标' if ok else '未达标'])
body+=tbl(['局面','算法','默认轮','默认 ΔEV','默认 NashConv','未过项','复测轮数与 NashConv','最终'],fr)
body+=title('判定口径与独立性')+tbl(['题组','逐座 EV 最大偏差上限','NashConv 上限','附加动作约束'],[
 ['强制过牌 / 确定性局面','1e-8','1e-8','概率归一、无非法概率、筹码收支平衡（含外部死钱）'],
 ['84 条固定底牌行动线','max(0.05, 0.003×底池)','max(0.10, 0.005×底池)','延用原行动线门槛'],
 ['7 个未知公共牌翻前例','0.02','0.03','AA / 55 跟注率误差 ≤0.005'],
 ['3 个八人边池临界例','0.0001','0.0001','根最优动作的概率总质量 ≥1−1e-5，平局可混合'],
 ['3 个极化河牌例','0.05','0.10','三项可解析行动频率最大误差 ≤0.02'],
 ['隐藏底牌 / 十人翻前 / 7条加权长线','0.05（两个三人决策加权例只记录偏差）','0.10','本次报告为自由求解预设的工程门槛']])
body+=par('每个局面逐座统计自由策略 EV，并检查概率有效、逐座最佳响应不低于当前策略、NashConv 与最佳响应增益之和一致。在三人转牌领打和六人桌挤压局面中有三名实际决策者，均衡可有多解，参考 EV 距离仅作诊断。这批带加权范围的题均保留根动作概率供检查。')
body+=par('7 份数学证书共 928 个信息集，有理数精确求值的 NashConv 均为 0。使用原生 Solver 核对了 7 组证书的逐座 EV、51 个根条件动作 EV 和 16 次单方解除策略锁的最佳响应。另把默认 CFR+ 自由求解的完整策略交给分数运算验证器，按公布小数消除概率和的舍入后，EV、BR、NashConv、根动作 EV 与程序报告的最大误差低于 4.7×10⁻¹³ 筹码。这一误差衡量对当前策略的求值精度，表中 NashConv 衡量当前策略离均衡的距离。')
body+=title('C++ 单元测试与交付版本')+par((P/'native-summary.txt').read_text().strip())
body+=par('原有回归也在本次运行通过，包括 49 个原生 API 检查、29 个 CLI 样例/模式检查、60 个随机局面 × 两种模式、6 个独立穷举最佳响应，以及本地 Study HTTP 检查。')
body+=title('运行条件与复现')+par('基准使用上次交付的 Linux x86-64 静态二进制，源码 03894e89f3ecc54f5006a0ee460262607c159388，SHA-256 为 142e67984a9a3433086990cc84906e1c36b441ff0f0631b2ec488ae99f56bea6。环境为报告运行时的 Intel Xeon Platinum 8573C 虚拟 CPU、Linux x86-64、GCC 14.2、C++17、-O2、单线程。每个输入沿用原有范围、牌堆、下注菜单和规模预算，434 个组合在每轮内打乱顺序、串行运行。')
body+=par('端到端时间用单调时钟包住启动已交付 CLI 至收完标准输出，包含启动、解析、计算、序列化与管道传输，不含 Python 解析 JSON。内核时间在同版本源码的 CLI 调用 solve() 前后加 steady_clock，包含建树、迭代、最佳响应及结果构造。每个组合先后运行两个二进制，各测三次，逐次核对输出字节相同；每种二进制测量前先预热。导出限制为起始街，后续街仍完整参与求解。另做的同轮数对照和加轮实验均有独立原始数据。共享虚拟机的调度与负载会影响耗时；P95 为样本分位数线性插值。')
body+=par('完整交付包中的 benchmark-results 目录提供原始三次计时、精度和重跑记录、独立有理数复算、CSV 与复现脚本。工作预算触发时记录错误码，不生成虚假的 EV。')
body+=title('434 项逐局结果')+'<div class="filter"><input id="q" placeholder="搜索题号、算法、街、达标状态" aria-label="搜索逐局结果"><span id="total"></span></div>'
allrows=[]
for r in sorted(rows,key=lambda x:(stages.index(x['stage']),x['id'],modes.index((x['mode'],x['algorithm'])))):
    allrows.append([r['id'],r['stage'],lab(r['mode'],r['algorithm']),r['iterations'],r['nodes'],fmt(r['ev_error']),fmt(r['nashconv']),fmt(100*r['nashconv']/r['pot'])+'%',fmt(med(r['kernel_ms'])),fmt(med(r['cli_ms'])),'达标' if not r['failed'] else '超限 '+','.join(r['failed'])])
body+='<div id="all">'+tbl(['题号','街','模式和算法','迭代数','节点','ΔEV','NashConv','NashConv / 底池','内核 ms','CLI ms','默认结果'],allrows)+'</div>'
styles='''*{box-sizing:border-box}body{margin:0;background:#f4f6f4;color:#182c27;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif}main{max-width:1280px;margin:auto;padding:30px clamp(16px,3vw,48px) 60px;background:white;border-top:7px solid #105746}h1{font-size:clamp(28px,4vw,42px);margin:0}h2{font-size:23px;margin:32px 0 6px;border-bottom:2px solid #a4c1b4}.eyebrow{color:#336853;margin:0}.scroll{overflow:auto}table{border-collapse:collapse;font-size:13px;margin-bottom:12px;font-variant-numeric:tabular-nums}th,td{padding:6px 8px;border-bottom:1px solid #d7e0db;text-align:left;vertical-align:top}th{background:#edf4f0;white-space:nowrap}tr:nth-child(even){background:#fafcfb}p{margin:.6em 0 1em;overflow-wrap:anywhere}.filter{display:flex;align-items:center;gap:18px;margin:12px 0}input{padding:8px;width:310px;max-width:85%;font:inherit}'''
doc='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GTO Solver 测试报告</title><style>'+styles+'</style><main>'+body+'</main><script>const q=document.getElementById("q"),rs=[...document.querySelectorAll("#all tbody tr")];function f(){let n=0;for(const r of rs){r.hidden=!r.innerText.toLowerCase().includes(q.value.trim().toLowerCase())&&!r.textContent.toLowerCase().includes(q.value.trim().toLowerCase());if(!r.hidden)n++}document.getElementById("total").textContent=n+" 项"}q.oninput=f;f()</script></html>'
(P/'gto-solver-test-report.html').write_text(doc)
with (P/'all-cases.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f);w.writerow(['id','street','mode','algorithm','iterations','pot','nodes','work','ev_exact','ev_observed','br_observed','max_abs_ev_diff','nashconv','ev_tolerance','ev_gated','nc_tolerance','frequency_error','failed_metrics','kernel_ms_1','kernel_ms_2','kernel_ms_3','cli_ms_1','cli_ms_2','cli_ms_3'])
 for r in rows:w.writerow([r[k] for k in ('id','stage','mode','algorithm','iterations','pot','nodes','work','exact_ev','ev','br','ev_error','nashconv','ev_limit','ev_gate','nash_limit','prob_error','failed')]+r['kernel_ms']+r['cli_ms'])
print('DEFAULT',434-len(failed),'RETRY',passed_again,'UNMET',len(failed)-passed_again)
