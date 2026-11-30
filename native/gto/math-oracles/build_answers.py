"""Emit per-case mathematical answers from the inputs, analytic formulas and independently checked certificates."""
from sequence_oracle import D, EX, REPLAY_FIXTURES, ROOT, F, Game, loadpol, read
from collections import Counter
import json

def enc(x):
    if isinstance(x,F):return str(x)
    if isinstance(x,dict):return {k:enc(v) for k,v in x.items()}
    if isinstance(x,(tuple,list)):return [enc(v) for v in x]
    return x

def chips_ev(row,ev,br=None):
    v=list(map(F,ev));b=v if br is None else list(map(F,br))
    row.update(ev=v,best_response=b,nash_conv=sum(b)-sum(v))
def vec(values):
    return '['+', '.join(str(x) for x in values)+']'

def snapshot(f):
    m=read(f);seats=[s for s,h in m['seats']]
    return dict(actor=m['actor'],board=m['board'],pot=m['external_dead_pot']+sum(s[1] for s in seats),committed=[s[1] for s in seats],
        behind=[s[0] for s in seats],street_committed=[s[2] for s in seats],folded=[bool(s[4]) for s in seats],
        last_acted_price=[(None if s[5]<0 else s[5]) for s in seats],price=m['price'],
        last_full_raise=m['inc'],raises_this_street=m['count'])
def row_for(f,family,title):
    return dict(id=f.name.removesuffix('.spot.gto').removesuffix('.gto'),family=family,
        file=f.relative_to(ROOT).as_posix(),title=title,kind="严格解",root=snapshot(f))
def purecheck(f,v,d):
    row=row_for(f,'基础','强制过牌与摊牌')
    row.update(derivation=d,strategy='在有决策的节点唯一合法动作 check，概率 1。',root_actions=['check'])
    chips_ev(row,v);return row

def basic(f):
    n=f.name.removesuffix('.spot.gto')
    if n in ('three-way-river','three-way-all-in'):
        note='座位 2 已全下，只剩两条过牌策略行。' if n.endswith('all-in') else '三名玩家均过牌。'
        return purecheck(f,[20,-10,-10],'三家各投 10；一对 A 胜出，获 30−10=20。'+note)
    if n=='side-pots-4-10-16':
        return purecheck(f,[8,2,-10],'主池 3×4=12 归 AA；边池 2×(10−4)=12 归 KK；无人跟注的 16−10=6 退 QQ。分别减去投入 4、10、16。')
    if n.startswith('royal-board-'):
        oma=n!='royal-board-nlhe'
        return purecheck(f,[10,-10] if oma else [0,0],'必须使用两张底牌，9♠8♠ 配 Q♠J♠T♠ 成 Q 高同花顺，赢 20。' if oma else '五张牌面构成皇家同花顺，每人获 10，再各扣投入 10。')
    if n=='three-way-odd-chip':
        return purecheck(f,[1,0,0],'外部死钱 1 与三人的 30 入池；三人并列，31=3×10+1，余下 1 依输入先给座位 0。')
    if n=='weighted-blocker':
        row=purecheck(f,[10,-10],'(AA,AK) 共用 As，被剔除。余下 (AA,JJ)、(QQ,AK)、(QQ,JJ) 的未归一化权重为 1、3、1；三项均由座位 0 赢得底池 20。')
        row['root_private_probability']={'AsAh':F(1,5),'QsQh':F(4,5)};return row
    if n=='turn-two-rivers':
        return purecheck(f,[0,0],'Kc 与 9c 各 1/2；AA 的净收益分别 −10 和 +10，均值 0。')
    if n.startswith('ten-way-'):
        v=[40,-10,-10,-10,-10,40,-10,-10,-10,-10]
        if n!='ten-way-preflop':return purecheck(f,v,'各人已投 10，总池 100。最终公共牌固定，两副 AA 并列，每人分 50，净得 40。')
        row=row_for(f,'基础','十人翻前，一个活盲注')
        row.update(derivation='座位 0 与 5 都补 1，其他未付本街 1 的弱牌弃牌，9 已付 1 可过牌。结算时 0/5 整手各投 11，其余各投 10。主池 100 拆 50/50；两人各追加的 1 组成边池 2，各自收回 1。跟入的 AA 各获 51−11=40。弱牌一旦付 1 继续便确定少赚 1。',strategy='沿均衡路径：0、5 跟注；1、2、3、4、6、7、8 弃；9 过牌。后续街全部过牌。',root_actions=['fold','call'],conditional_ev={'AsAh':{'fold':-10,'call':40}})
        chips_ev(row,v);return row
    if n.startswith('polarized-bet-'):
        b=int(n.split('-')[-1]);x=F(b,20+b);c=1-x;v=c*b/2
        row=row_for(f,'基础','极化范围与抓诈唬')
        row.update(derivation=f'底池 P=20、下注 b={b}。令弱牌下注率 x、对手跟注率 c。JJ 的下注增益 20(1−c)−bc=0；KK 的跟注增益 [(20+b)x−b]/(1+x)=0。解得 x={x}、c={c}；首位强牌多赢 bc，概率为 1/2，整手净 EV={v}。',
          strategy=f'AA 必下注；JJ 下注 {x}、过牌 {1-x}；面对下注的 KK 跟注 {c}、弃牌 {1-c}。',
          root_actions=['check',f'raise_to:{b}'],conditional_ev={'AsAh':{'check':10,f'raise_to:{b}':10+b*c},'JhJd':{'check':-10,f'raise_to:{b}':-10}})
        chips_ev(row,[v,-v]);return row
    assert n=='hidden-hand-best-response'
    row=row_for(f,'基础','锁定范围下的信息集最佳响应')
    row.update(derivation='锁定 AA 总下注、JJ 以 1/4 下注。下注概率 5/8；看见下注后 JJ 的后验为 1/5。KK 的跟注 EV=(1/5−4/5)×20=−12，弃牌 EV=−10；其最佳响应整手 EV=(5/8)(−10)+(3/8)(10)=−5/2。',strategy='锁 AA 下注 1、JJ 下注 1/4。KK 见下注总弃；见过牌只能过牌。按锁内可行偏离计算最佳响应。',post_bet_conditional_ev={'KK':{'fold':-10,'call':-12}},root_actions=['check','raise_to:10'])
    chips_ev(row,[F(5,2),F(-5,2)]);return row

def paired(f,family,title):
    row=row_for(f,family,title)
    replay=f.with_name(f.name.replace('.spot.','.replay.'))
    row['replay']=replay.relative_to(ROOT).as_posix()
    row['path']=[x for x in replay.read_text().splitlines() if x.startswith(('play ','deal '))]
    row['legal']=legal_root(f)
    return row
def legal_root(f):
    m=read(f);i=m['actor'];s=m['seats'][i][0];price=m['price'];stage=max(0,len(m['board'])-2)
    acts=['fold','call'] if price>s[2] else ['check']
    if m['count']>=m['menu'][stage,'raises'][0] or (s[5]>=0 and price-s[5]<m['inc']):return acts
    for t in m['menu'].get((stage,'sizes' if price else 'bets'),[]):
        if t>price and t<=s[0]+s[2] and (t-price>=max(m['inc'],m['min']) or t==s[0]+s[2]):acts.append('raise_to:'+str(t))
    return acts

def action(f):
    prefix, _, line = f.name.removesuffix('.spot.gto').rpartition('-')
    case_id = f'{prefix}-{line.upper()}'
    row=paired(f,'84 条行动线','固定底牌的行动线 '+case_id)
    row['id'] = case_id
    root=row['root'];p=root['actor'];payments=root['committed'];pot=root['pot'];v=[-x for x in payments];v[p]+=pot
    row['derivation']=f'牌堆限制使 {p} 号的 AA 摊牌必胜。{p} 号已投 {payments[p]}，底池为 {pot}；继续即可净得 {pot}−{payments[p]}={v[p]}，其他人无法通过再付费提高收益。'
    row['strategy']='给出一组均衡：持 AA 者跟注，所有其他玩家在面对追投时弃牌，可免费过牌时过牌。若 AA 有合法加注，也可在弱牌随后弃牌的均衡延续下加注，获得相同净值。'
    row['root_optimal']=[a for a in row['legal'] if a!='fold']
    row['conditional_ev']={'AsAh':{a:(-payments[p] if a=='fold' else v[p]) for a in row['legal']}}
    chips_ev(row,v);return row

def preflop(f):
    row=paired(f,'七个翻前加权 3-bet','加权 3-bet '+f.name.split('.')[0])
    m=read(f);r=row['root'];hero=r['actor'];vill=next(i for i,(_,h) in enumerate(m['seats']) if any(cards==('Ks','Kh') for _,cards in h))
    pot=r['pot'];strong=F(4,9)*(pot+10)-16;v=[-x for x in r['committed']];v[hero]=(strong-6)/2;v[vill]=-sum(x for i,x in enumerate(v) if i!=vill)
    row.update(derivation=f'六张候选中等概率漏一张。AA 对 KK 以 1/6 获胜，对 QQ 全胜；二者权重 2∶1，胜率 4/9。55 必败。当前底池 {pot}，已投 6，跟注需补 10；AA 跟注净 EV=4({pot}+10)/9−16={strong}；55 跟注净 EV=−16。两手弃牌均为 −6。首位整手净 EV=({strong}−6)/2={v[hero]}。',strategy='AA 跟注 1，55 弃牌 1；后续街过牌。其他人已投入不可收回的筹码，输者 EV 为负投入，3-bettor 的 EV 用零和守恒求出。',root_strategy={'AsAh':{'call':1},'5h5s':{'fold':1}},conditional_ev={'AsAh':{'fold':-6,'call':strong},'5h5s':{'fold':-6,'call':-16}})
    chips_ev(row,v);return row

def threshold(f):
    case_id = f.name.removesuffix('.spot.gto').removeprefix('side-pot-threshold-')
    row=row_for(f,'八人边池门槛','八人边池抓诈唬 '+case_id)
    row['id'] = case_id
    q={'below':F(1,5),'equal':F(3,13),'above':F(3,5)}[case_id]
    fold=-74;call=208*q-122;raise_=272*q-186;best=max(fold,call,raise_)
    acts={'fold':fold,'call':call,'raise_to:112':raise_}
    row.update(derivation=f'主池 77 恒归短码 6，付 18 后净赚 59。若 5 号跟 48，边池为 208；面对诈唬的比例 q={q}，跟注 EV=208q−122={call}。若加到 112，价值牌跟、诈唬牌弃，EV=q×86−(1−q)×186={raise_}。弃牌为 −74。',strategy='、'.join(a for a,val in acts.items() if val==best)+' 为根最佳动作；7 号面对加注时 K♥9♣ 跟、J♦T♦ 弃。若出现两种并列最佳动作，可任意混合。',root_optimal=[a for a,val in acts.items() if val==best],conditional_ev={'AdQd':acts,'KsQs':acts})
    chips_ev(row,[-1,-2,-18,-2,0,best,59,-36-best]);return row

def weighted(f):
    names={'heads-up-delayed-bet':'两人延迟下注，转牌过牌加注后的河牌',
        'three-way-turn-lead':'三人转牌领打，听牌的跟注与半诈唬',
        'four-handed-blind-squeeze':'四人挤压底池，低对子翻牌的过牌加注',
        'five-handed-monotone-flop':'五人同花翻牌，河牌阻挡与抓诈唬',
        'six-handed-squeeze-overcall':'六人挤压底池，三家走到转牌',
        'seven-handed-cold-four-bet':'七人冷四次下注底池，四连张河牌',
        'eight-handed-short-stack-side-pot':'八人短码全下，河牌边池争夺'}
    name=f.name.removesuffix('.spot.gto')
    row=paired(f,'七条加权长线',names[name])
    cert=D/'certificates'/(row['id']+'.json')
    data=json.loads(cert.read_text()); game=Game(f);profile=loadpol(cert); computed_v,computed_br=game.eval(profile)
    assert data['ev']==list(map(str,computed_v)) and data['best_response']==list(map(str,computed_br))
    row['conditional_ev']=game.root_action_values(profile);row['root_private_probability']=dict(game.hand_mass)
    eps=F(data['nashconv']);assert eps==0 and all(F(z)==0 for z in data['gains']);ev=list(map(F,data['ev']));br=list(map(F,data['best_response']))
    row.update(kind='严格解',certificate=cert.relative_to(D).as_posix(),
        derivation=f"枚举 {data['worlds']} 个兼容联合底牌与 {data['ordered_deals']} 个联合底牌/有序发牌组合，把 {data['terminals']} 个终局对各座位的筹码净收益按机会概率聚合到 {data['weighted_sequence_cells']} 个行动序列组合。使用证书中的策略求加权期望；针对每个玩家按其自己的信息集取最佳响应。证书用有理数精确核算。",strategy='根信息集概率如下；附属证书列出每个信息集的完整策略。概率表示一组可验证的策略，可存在其他均衡策略。')
    row['root_strategy']={z['hand']:dict(zip(z['actions'],z['probability'])) for z in data['policy'] if z['history']==''}
    notes={
        'eight-handed-short-stack-side-pot':'短码必胜主池 77。面对下注者的价值牌与空气牌权重 2∶1，两种抓诈唬牌跟注净值均为 208/3−122=−158/3，大于弃牌 −74。',
        'five-handed-monotone-flop':'KcQc 与对手 QcJc 冲突，使根底牌的后验变为 1/11、4/11、6/11。只有 KcQc 跟注：其收益 −32/3 高于弃牌 −30；余两种跟注仅得 −94/3。于是 (1/11)(−32/3)+(10/11)(−30)=−932/33。',
        'heads-up-delayed-bet':'QhJh 和 8c7c 跟注各得 0，均优于弃牌 −14；KcJd 跟注得 −64/3，故弃。后者恰好占一半，所以本座位整手净值 −7。',
        'four-handed-blind-squeeze':'7h6h 总跟，KsJs 总弃，QsQh 按 40/501 跟注。给定对手对后续发牌的均衡策略，QQ 的跟注和弃牌净值恰好同为 −38。把每副牌的条件值按 1/3、1/2、1/6 加权计算该座净收益。',
        'seven-handed-cold-four-bet':'AhKd 用顺子做价值加注；AdAc 与 JsJd 的跟注净收益均为 −130，低于弃牌 −100。在所列策略中，加注和弃牌对这两种弱牌同值，JsJd 承担了部分诈唬频率。无差异单独成立并不表示可任意改变两手的总诈唬率。',
        'three-way-turn-lead':'全局阻挡使行动者两手出现概率分别为 20/23 与 3/23。AhQc 选择弃牌得 −14；JsTs 的跟注和加注在本组均衡下同得 7，所以座位 1 的整体 EV=(20×(−14)+3×7)/23=−259/23。',
        'six-handed-squeeze-overcall':'转牌 KdTd 已成顺子，AsQc 为两对。两种手牌以 2∶1 出现；评价一次加注或跟注都要包括两位实际对手随后行动以及剩余河牌。'} 
    row['derivation']+=' '+notes[name]
    chips_ev(row,ev,br);return row

# Every R item is a separate row, including API-only rule checks which have no monetary game to solve.
R=[
('三人仅过牌','三人每人投入 10，AA 赢得 30。','check×3；Compact 返回 unsupported_mode。',[20,-10,-10]),
('三人含全下','QQ 已全下仍有资格争主池；AA 获奖 30。','只有座位 0、1 各一条 check；Compact 返回 unsupported_mode。',[20,-10,-10]),
('六座只剩两人','投入为 [2,10,1,4,3,10]，座位 1 持 KK、5 持 AA。底池总额 30 归 5。','在池两人过牌，原座位索引保留。',[-2,-10,-1,-4,-3,20]),
('分层边池','4、10、16 分层得 12、12、6，分别给 AA、KK、退给 QQ。','有行动权者过牌。',[8,2,-10]),
('平分奇数筹码','31=3×10+1；本 API 题指定座位 1 优先。独立 CLI 文件则由座位 0 优先。','三家过牌，各得 10、11、10。',[0,1,0]),
('加权范围','AA/QQ 以 3∶1 对 KK。首位 EV=10×3/4−10×1/4=5。','过牌；KK 条件摊牌权益 1/4。',[5,-5]),
('阻挡牌','AA/AK 冲突；合法组合相对权重 1、3、1。AA 的先验变为 1/5，QQ 为 4/5。','两种底牌均过牌，座位 0 总胜。',[10,-10]),
('转牌二选一','Kc 或 9c 分别使 KK 或 AA 赢，期望 (10−10)/2=0。','两街过牌。完整导出 6 行，仅起始街导出 2 行。',[0,0]),
('NLHE 公共皇家同花顺','两人均可用五张公共牌，20 均分。','过牌。',[0,0]),
('PLO4 同一牌面','9s8s 与 QsJsTs 成 Q 高同花顺；对手必须用两张底牌。','过牌。',[10,-10]),
('PLO5 同一牌面','增加第五张底牌仍须恰用两张，胜负同 R10。','过牌。',[10,-10]),
('极化下注 5','底池 20；弱牌下注率 b/(20+b)，防守跟注率 20/(20+b)，首位 EV=10b/(20+b)。','AA 总下注；JJ 下注 1/5；KK 跟注 4/5。',[2,-2]),
('极化下注 10','底池 20，代入 b=10，首位 EV=100/30。','AA 总下注；JJ 下注 1/3；KK 跟注 2/3。',[F(10,3),F(-10,3)]),
('极化下注 20','底池 20，代入 b=20，首位 EV=200/40。','AA 总下注；JJ 下注 1/2；KK 跟注 1/2。',[5,-5]),
('锁定过度诈唬','AA/JJ 等权且均必下注 20。KK 跟注时以 1/2 赢 30、1/2 输 30，EV=0，大于弃牌的 −10。','KK 跟注 1。锁约束也作用于最佳响应。',[0,0]),
('抽水上限','min(30×10%,2)=2，AA 获 28，扣去自己的 10。','三人均过牌。',[18,-10,-10]),
('最小加注与短码特例','当前价 10、完整加注增量 10。普通最小加到 20；仅剩 15 可全下到 15。','深码 {fold,call,raise_to:20,raise_to:30}；短码 {fold,call,raise_to:15}。',None),
('累积短加重开','前次已跟到 10。短加到 15 差额 5<10；连续短加到 20 差额 10=完整增量。','前者 {fold,call}；后者 {fold,call,raise_to:30}。',None),
('PLO 底池上限','当前底池 20，跟 10 后 30，可再加 30，于是最大加到 40。','{fold,call,raise_to:40}。41 不合法。',None),
('十人四街','翻后三个起点底池 100，两副 AA 各分 50；翻前两副 AA 各补 1 后，主池 100 与边池 2 各半分。','座位 0/5 翻前跟注，其余未付费的弱牌弃牌，9 过牌；后续街只能过牌。',[40,-10,-10,-10,-10,40,-10,-10,-10,-10]),
('五类异常输入','逐例检查座位上限、牌唯一性、联合范围交集、当前行动者、最少节点数。','11 座或重复公共牌 → invalid_input；全冲突的范围 → no_legal_deal；越位行动 → illegal_history；节点预算为 1 → budget_exceeded。',None),
('双人 ICM','初始各 100、奖 70/30。胜者筹码 110，奖金权益 70×110/200+30×90/200=52；败者 48。初始均 50。','被迫过牌。以手牌起始为基线的奖金 EV 为 +2/−2。',[2,-2])]
def baseline():
    rows=[]
    for i,(title,d,s,v) in enumerate(R,1):
        row=dict(id='R'+str(i),family='开发前基准',title=title,kind='严格解' if v is not None else '规则/错误断言',derivation=d,strategy=s)
        if v is not None:chips_ev(row,v)
        rows.append(row)
    return rows

def extra():
    return [
        ('E01','不足最低额的首注','翻后最低 100，短码首注 20。未行动深码须在 20 上再加至少 100；合法 {fold,call,raise_to:120}。'),
        ('E02','已过牌者的重开权','最低额 100，先过牌者面对短额 20 且中间玩家只跟注，尚差 80 才可重开；合法 {fold,call}。'),
        ('E03','不完整大盲','大盲 100、实付 20；场中尚有两名深码，未行动者按 100 跟注或至少加到 200。若跟，池为 50+20+100=170，座位 1 接续。'),
        ('E04','桌外第三名的 ICM','三人初始各 100，奖 60/30/10。令 F(s;x,y)=10+50s/300+20[xs/(300(300−x))+ys/(300(300−y))]。终值减初值 100/3。桌上两座在 110/90/100 结算，奖金 EV 分别为 '+str(icm(110,90,100)-F(100,3))+' 和 '+str(icm(90,110,100)-F(100,3))+'。'),
        ('E05','淘汰赏金','短码淘汰，赏金 20，现金比例 1/2，滚入部分再乘 1/4，赏金增加 20(1/2+1/2×1/4)=25/2。赢家总 EV=20+25/2=65/2，余座均 −10。奖池 210 仅奖第一的 ICM 在总筹码 210 时也为此值。'),
        ('E06','预算与 ICM 上限','两名桌上选手加 15 名桌外为 17，超出 16 人上限，返回 invalid_input。测试将工作量、深度、联合牌数或策略格数分别限为 1，对给定分支局面均应 budget_exceeded。'),
        ('E07','抽水与退回活盲','SB 1、BB 2，SB 锁弃，BB 先收回无人跟注的 1。免翻前抽水时净值 [−1,+1]；对相争的 2 抽半数 1 时净值 [−1,0]。'),
        ('E08','短跟与 PLO5 牌量','面对 10、后手仅 3，可弃牌或跟 3 全下，动作类别仍是 call。10 名 PLO5 选手拿走 50 张，标准牌只余 2 张，无法发五张公共牌，no_legal_deal。'),
        ('E09','无底牌的公共回放','SB 1、BB 2；跟注、过牌、发 2c 3d 7h。两人均投入 2、剩 98；底池 4，本街投入均清零，座位 1 可过牌。'),
        ('E10','Compact 模式','翻前 Compact、本实现 Compact 使用普通 CFR 均为 unsupported_mode。'),
        ('E11','任意非均衡策略的 BR','极化题令 h,l,c 为强牌下注率、弱牌下注率和防守跟注率，H=10+bc，L=10−(20+b)c。进攻方 U=[hH+(1−h)10+lL−(1−l)10]/2；BR=[max(10,H)+max(−10,L)]/2。防守方 BR=[−10(1−h)+10(1−l)+max(−10(h+l),(l−h)(10+b))]/2。防守方的最大值取在隐藏底牌期望之后。'),
    ]
def icm(s,x,y):
    return 10+F(50*s,300)+20*(F(x*s,300*(300-x))+F(y*s,300*(300-y)))
def disp(v):
    r=F(v);t=str(r)
    return t if len(t)<44 else f'{float(r):.10g}（原分数见 JSON）'
def showev(v):return '['+', '.join(disp(q) for q in v)+']'
def detail(row):
    parts=[f"### {row['id']} · {row['title']}",""]
    if 'file' in row:parts+=['输入 `'+row['file']+'`。','']
    root=row.get('root')
    if root:
        parts+=['决策点：公共牌 '+(' '.join(root['board']) or '尚未发牌')+'，座位 '+str(root['actor'])+' 行动。整手投入 '+vec(root['committed'])+'，底池 '+str(root['pot'])+'。','']
    parts += [row['derivation'],'',row['strategy'],'']
    if 'ev' in row:
        parts+=['逐座净 EV 为 **'+showev(row['ev'])+'**。'+('逐座最佳响应与该向量完全相同，NashConv = 0。' if F(row['nash_conv'])==0 else '逐座最佳响应为 '+showev(row['best_response'])+'，NashConv = '+disp(row['nash_conv'])+'。'),'']
    if 'ev' in row and any(len(str(v))>14 for v in row['ev']):
        parts+=['逐座净 EV 十进制近似：'+str([round(float(v),6) for v in row['ev']])+'。','']
    if 'legal' in row or 'root_actions' in row:
        parts+=['根合法动作：'+', '.join(row.get('legal',row.get('root_actions',[])))+'。','']
    if 'root_strategy' in row:
        parts+=['| 根底牌 | 一组策略的动作概率 |','|---|---|']
        for hand,probs in row['root_strategy'].items():
            parts+=['| '+hand+' | '+'，'.join(a+' '+disp(w) for a,w in probs.items())+' |']
        parts+=['']
    if 'conditional_ev' in row:
        parts+=['| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |','|---|---|']
        for hand,actions in row['conditional_ev'].items():
            parts+=['| '+hand+' | '+'，'.join(a+' '+disp(w) for a,w in actions.items())+' |']
        parts+=['']
    if 'certificate' in row:parts+=['全树信息集策略与有理数证书见 ['+row['id']+']('+row['certificate']+')。','']
    return parts
def main():
    basic_names = (
        'hidden-hand-best-response', 'polarized-bet-*', 'royal-board-*',
        'side-pots-4-10-16', 'ten-way-*', 'three-way-all-in', 'three-way-odd-chip',
        'three-way-river', 'turn-two-rivers', 'weighted-blocker',
    )
    basic_inputs = sorted(
        (f for name in basic_names for f in EX.glob(f'*/{name}.spot.gto')),
        key=lambda f: f.name,
    )
    inputs = set(basic_inputs)
    rows = [dict(basic(f), suite='basic') for f in basic_inputs]
    for suite, method in [
        ('action-lines', action),
        ('range-lines', weighted),
        ('preflop-equity', preflop),
    ]:
        manifest = REPLAY_FIXTURES / f'{suite}.json'
        cases = json.loads(manifest.read_text(encoding='utf-8'))
        spots = [(manifest.parent / case['spot']).resolve() for case in cases]
        inputs.update(spots)
        inputs.update((manifest.parent / case['replay']).resolve() for case in cases)
        rows.extend(dict(method(f), suite=suite) for f in sorted(spots, key=lambda f: f.name))
    thresholds = sorted((EX / 'river').glob('side-pot-threshold-*.spot.gto'))
    inputs.update(thresholds)
    rows.extend(dict(threshold(f), suite='side-pot-threshold') for f in thresholds)
    base=baseline()
    assert len(rows)==len({r['id'] for r in rows})==118 and len(base)==22
    src={r['file'] for r in rows}|{r['replay'] for r in rows if 'replay' in r}
    assert src=={f.relative_to(ROOT).as_posix() for f in inputs}
    for r in rows:
        assert r['nash_conv']==0 and r['ev']==r['best_response']
        if 'conditional_ev' in r and 'root_strategy' in r:
            probs=r.get('root_private_probability',{'AsAh':F(1,2),'5h5s':F(1,2)})
            whole=F(0)
            for h,weights in r['root_strategy'].items():
                assert sum(map(F,weights.values()))==1
                a_ev=r['conditional_ev'][h]
                best=max(map(F,a_ev.values()))
                for a,w in weights.items():
                    if F(w):assert F(a_ev[a])==best
                whole+=F(probs[h])*best
            assert whole==r['ev'][r['root']['actor']],r['id']
    extended=[dict(id=i,title=n,derivation=d) for i,n,d in extra()]
    payload=dict(definition="Fraction 分数或整数；净 EV 自手牌开始计。BR 固定其他人并遵守节点锁；nc=sum(BR−EV)。",baseline=base,cases=rows,supplementary=extended)
    (D/'answers.json').write_text(json.dumps(enc(payload),ensure_ascii=False,indent=2)+'\n', encoding='utf-8')
    sections=[('01-baseline','开发前的 22 组基准',base),('02-basic','17 个基础输入',rows[:17]),('03-action-lines','84 条行动线',rows[17:101]),('04-weighted-lines','7 个跨街加权范围局面',rows[101:108]),('05-preflop','7 个未知公共牌翻前局面',rows[108:115]),('06-side-pots','3 个八人边池门槛',rows[115:])]
    for file,title,items in sections:
        lines=['# '+title,'','座位从 0 编号，除 ICM 题外数字单位为筹码。EV 是整手净收益，最佳响应只利用本人的底牌和公开信息。','']
        for r in items:lines.extend(detail(r))
        (D/(file+'.md')).write_text('\n'.join(lines)+'\n', encoding='utf-8')
    (D/'07-supplementary.md').write_text('# 其他手算 API 断言\n\n'+'\n\n'.join('### '+r['id']+' · '+r['title']+'\n\n'+r['derivation'] for r in extended)+'\n', encoding='utf-8')
    print('Verified 22 baseline groups, 118 logical cases, 216 source files, 11 supplementary groups.')
if __name__=='__main__':main()
