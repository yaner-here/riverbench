"""Seven individually authored betting histories; expected endpoint figures are literal ledgers."""
from pathlib import Path
import json
D=Path(__file__).resolve().parent
EXAMPLES = D.parent / "examples"
# Shorthand: x check, c call, f fold, integer = raise-to, | next street.
cases=[
dict(name="heads-up-delayed-bet",board="Kh 8h 2c 8d 3h",extra="",history="0c 1x | 1x 0x | 1x 0:4 1:12 0c | 1x 0:18",
    actor=1,pot=46,paid=[32,14],street=[18,0],fold=[],last=[18,0],inc=18,count=1,legal=["fold","call","raise_to:48"],
    ranges={0:"3:Ah5h 2:KsQd 1:Ad4d",1:"2:QhJh 1:8c7c 3:KcJd"},menus=[([],[]),([],[]),([4],[12]),([18],[48])]),
dict(name="three-way-turn-lead",board="Qs Jd 4s 2c",extra="As 9h 4h 8s",history="2:6 0c 1c | 0x 1x 2:8 0c 1c | 0:14",
    actor=1,pot=56,paid=[28,14,14],street=[14,0,0],fold=[],last=[14,-1,-1],inc=14,count=1,legal=["fold","call","raise_to:42"],
    ranges={0:"3:QhJh 1:KsTs",1:"2:AhQc 1:JsTs",2:"1:AdKd 2:9sTs"},menus=[([],[6]),([8],[]),([14],[42]),([12],[])]),
dict(name="four-handed-blind-squeeze",board="7s 7c 2d",extra="4h Ah Td",history="2:6 3c 0f 1:22 2c 3f | 1x 2:16 1:48",
    actor=2,pot=115,paid=[1,70,38,6],street=[0,48,16,0],fold=[0,3],last=[-1,48,16,-1],inc=32,count=2,legal=["fold","call"],
    ranges={1:"3:AsAc 1:AdKd",2:"2:7h6h 3:QsQh 1:KsJs"},menus=[([],[6,22]),([16],[48]),([],[]),([20],[])]),
dict(name="five-handed-monotone-flop",board="Ac Tc 5c Td 2s",extra="",history="2f 3:6 4c 0c 1c | 0x 1:8 3c 4f 0c | 0x 1x 3:16 0f 1c | 1x 3:22",
    actor=1,pot=102,paid=[14,30,0,52,6],street=[0,0,0,22,0],fold=[0,2,4],last=[-1,0,-1,22,-1],inc=22,count=1,legal=["fold","call","raise_to:60"],
    ranges={1:"1:KcQc 2:Ts9s 3:AdJh",3:"2:AhTh 3:QcJc 1:KsQs"},menus=[([],[6]),([8],[]),([16],[]),([22],[60])]),
dict(name="six-handed-squeeze-overcall",board="Ah Qd 7d Js",extra="Tc 3d Kc 2h",history="2:6 3f 4c 5:20 0f 1c 2c 4f | 1x 2x 5:18 1c 2c | 1x 2:30 5c",
    actor=1,pot=181,paid=[1,38,68,0,6,68],street=[0,0,30,0,0,30],fold=[0,3,4],last=[-1,0,30,-1,-1,30],inc=30,count=1,legal=["fold","call","raise_to:84"],
    ranges={1:"2:KdTd 1:AsQc",2:"2:AcJh 1:9d8d",5:"2:AdKs 1:QhQs"},menus=[([],[6,20]),([18],[]),([30],[84]),([20],[])]),
dict(name="seven-handed-cold-four-bet",board="Qs Jh 9s Tc 2d",extra="",history="2f 3:6 4:18 5f 6:44 0f 1f 3f 4c | 4x 6x | 4:20 6:56 4c | 4:30",
    actor=6,pot=239,paid=[1,2,0,6,130,0,100],street=[0,0,0,0,30,0,0],fold=[0,1,2,3,5],last=[-1,-1,-1,-1,30,-1,-1],inc=30,count=1,legal=["fold","call","raise_to:90"],
    ranges={4:"1:AsKs 2:QhQc 2:8h8d",6:"3:AhKd 2:AdAc 1:JsJd"},menus=[([],[6,18,44]),([],[]),([20],[56]),([30],[90])]),
dict(name="eight-handed-short-stack-side-pot",board="9d 6c 5d Kc 2h",extra="",history="2c 3c 4f 5:10 6c 7c 0f 1f 2c 3f | 2x 5x 6:8 7c 2c 5:28 7c 2f | 5x 7:36 5c | 5x 7:48",
    actor=5,pot=237,paid=[1,2,18,2,0,74,18,122],street=[0,0,0,0,0,0,0,48],fold=[0,1,2,3,4],short={6:18},last=[-1,-1,-1,-1,-1,0,-1,48],inc=48,count=1,legal=["fold","call","raise_to:112"],
    ranges={5:"2:AdQd 3:KsQs",6:"1:7d8d 1:9h9s",7:"2:Kh9c 1:JdTd"},menus=[([],[10]),([8],[28]),([36],[]),([48],[112])])]
def write(g):
    n=len(g["paid"]);pre=0 if n==2 else 2;pos=1 if n==2 else 0
    board=g["board"].split();deck=board+g["extra"].split();out=[];street=0
    for v in g["history"].split():
        if v=="|":
            out.append("deal "+" ".join(board[:3] if street==0 else [board[street+2]]));street+=1
        elif ":" in v:
            seat,size=v.split(":");out.append(f"play {seat} raise_to {size}")
        else:
            out.append(f"play {v[:-1]} "+{"c":"call","x":"check","f":"fold"}[v[-1]])
    street_name = ("preflop", "flop", "turn", "river")[street]
    folder = EXAMPLES / street_name
    folder.mkdir(parents=True, exist_ok=True)
    combos={}
    used=set(deck)
    for i,s in g["ranges"].items():
        combos[i]=[]
        for item in s.split():
            w,hand=item.split(":");cards=[hand[:2],hand[2:]];combos[i].append((w,*cards));used.update(cards)
    unused=iter(c for r in "23456789TJQKA" for s in "cdhs" if (c:=r+s) not in used)
    for i in range(n):
        if i not in combos:combos[i]=[(1,next(unused),next(unused))]
    stacks=[g.get("short",{}).get(i,250) for i in range(n)]
    def make(snapshot):
        b=board if snapshot else []
        a,price,inc,count=(g["actor"],max(g["street"]),g["inc"],g["count"]) if snapshot else (pre,2,2,0)
        lines=["river-gto-v1","mode custom 0 1","variant nlhe","utility chip_ev","limits 2000 1 800000 400000000 128 10000",
               f"state {a} {pos} {price} {inc} {count} 2 0 1 1","straddle -1 0","rake 1 0 0 0",
               " ".join(["board",str(len(b)),*b])," ".join(["deck",str(len(deck)),*deck]),f"seats {n}"]
        for i in range(n):
            c=g["paid"][i] if snapshot else [1,2,*([0]*(n-2))][i]
            sc,fold,last=(g["street"][i],int(i in g["fold"]),g["last"][i]) if snapshot else (c,0,-1)
            lines.append(f"seat {stacks[i]-c} {c} {sc} 0 {fold} {last} {len(combos[i])}")
            lines += [f"hand {w} {first} {second}" for w,first,second in combos[i]]
        for t,(bets,raises) in enumerate(g["menus"]):
            lines += [f"raises {t} {max(1,len(raises)+(1 if bets else 0))}"]
            if bets:lines += [f"bets {t} "+" ".join(map(str,bets))]
            if raises:lines += [f"sizes {t} "+" ".join(map(str,raises))]
        if not snapshot:lines += [f"posts {0 if n==2 else n-1} 0 1 1 2",*out]
        name=g["name"]+(".spot.gto" if snapshot else ".replay.gto")
        (folder/name).write_text("\n".join(lines)+"\n", encoding="utf-8")
        return f"../examples/{street_name}/{name}"
    assert g["pot"]==sum(g["paid"])
    return dict(id=g["name"],players=n,street=street_name,line="weighted",
                replay=make(False),spot=make(True),pot=g["pot"],actor=g["actor"],committed=g["paid"],
                behind=[x-y for x,y in zip(stacks,g["paid"])],street_committed=g["street"],folded=[i in g["fold"] for i in range(n)],
                current_bet=max(g["street"]),last_full_raise=g["inc"],raises_this_street=g["count"],board=board,
                legal=g["legal"],last_acted_price=[None if x==-1 else x for x in g["last"]],history=out)
if __name__=="__main__":
    (D/"range-lines.json").write_text(json.dumps([write(g) for g in cases],indent=2)+"\n", encoding="utf-8")
