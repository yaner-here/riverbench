"""Expand the hand-designed lines and the independently specified endpoint ledgers.
No solver import, random draw, action interpreter or solver output is used.
"""
from pathlib import Path
import json

OUT = Path(__file__).resolve().parent
EXAMPLES = OUT.parent / "examples"
BOARD = ["2c", "3d", "7h", "8s", "9c"]
HANDS = ["Ks Kh", "Qs Qh", "Js Jh", "Ts Th", "6s 6h", "5s 5h", "4s 4h"]
STREETS = ["preflop", "flop", "turn", "river"]
def act(seat, name):
    return f"play {seat} " + (f"raise_to {name}" if isinstance(name, int) else name)

def past_round(index, family, order):
    first, second, *others = order
    if index == 0:
        if family == "A":
            return [act(first, 6)] + [act(i, "call") for i in order[1:]]
        if family == "B":
            return [act(i, "call") for i in order[:-1]] + [act(order[-1], "check")]
        return [act(first, 6), act(second, 16)] + [act(i, "call") for i in others+[first]]
    if (index, family) in [(1, "A"), (2, "C")]:
        return [act(i, "check") for i in order]
    if (index, family) == (2, "A"):
        return [act(first, 6)] + [act(i, "call") for i in order[1:]]
    if (index, family) == (1, "B"):
        return [act(first, "check"), act(second, 6)] + [act(i, "call") for i in others+[first]]
    return [act(first, 6), act(second, 16)] + [act(i, "call") for i in others+[first]]

def build(n, st, family):
    # Heads-up button posts SB; at a larger table seats 0/1 always post SB/BB.
    pre = list(range(2, n))+[0, 1]
    post = list(range(n)) if n>2 else [1, 0]
    order = post if st else pre
    first, second, *rest = order
    blinds = [1, 2]+[0]*(n-2)
    # Closed rounds leave the following equal contributions per seat.
    per_round = {"A":[6,0,6], "B":[2,6,16], "C":[16,16,0]}
    base = sum(per_round[family][:st])
    paid = [0]*n if st else blinds.copy()
    last = [-1]*n
    folded = [False]*n
    history = []
    for i in range(st):
        history += past_round(i, family, pre if i==0 else post)
        history += ["deal "+" ".join(BOARD[:3] if i==0 else BOARD[i+2:i+3])]
    def append(i, move):
        history.append(act(i, move))
    # The ledger is specified per line independently of the replay transition implementation.
    if family == "A" and st==0:
        append(first,6)
        paid[first]=last[first]=6
        for k,i in enumerate(order[1:-1]):
            if k%2:
                append(i,"call")
                paid[i]=last[i]=6
            else:
                append(i,"fold")
                folded[i]=True
        actor,price,increment,count=order[-1],6,4,1
        next_size=16
    elif family == "A":
        for i in order[:-1]:
            append(i,"check")
            last[i]=0
        append(order[-1],6)
        append(first,18)
        paid[order[-1]]=last[order[-1]]=6
        paid[first]=last[first]=18
        actor,price,increment,count=second,18,12,2
        next_size=42
    elif family == "B" or st==0:
        append(first,6)
        append(second,16)
        paid[first]=last[first]=6
        paid[second]=last[second]=16
        for k,i in enumerate(rest):
            if k%2==0:
                append(i,"call")
                paid[i]=last[i]=16
            else:
                append(i,"fold")
                folded[i]=True
        if family=="B":
            actor,price,increment,count=first,16,10,2
        else:
            append(first,32)
            paid[first]=last[first]=32
            actor,price,increment,count=second,32,16,3
        next_size=None
    else:
        append(first,"check")
        append(second,6)
        paid[second]=last[second]=6
        for k,i in enumerate(rest):
            if k%2==0:
                append(i,"call")
                paid[i]=last[i]=6
            else:
                append(i,"fold")
                folded[i]=True
        append(first,18)
        append(second,42)
        paid[first]=last[first]=18
        paid[second]=last[second]=42
        for k,i in enumerate(rest):
            if k%2==0:
                append(i,"fold")
                folded[i]=True
        actor,price,increment,count=first,42,24,3
        next_size=None
    chips=[base+x for x in paid]
    total=sum(chips)
    stacks=[200+10*(i%3) for i in range(n)]
    hands=iter(HANDS)
    holes=["As Ah" if i==actor else next(hands) for i in range(n)]
    legal=["fold","call"]+([f"raise_to:{next_size}"] if next_size else [])
    stem=f"{n}p-{STREETS[st]}-{family}"
    folder=EXAMPLES/STREETS[st]
    folder.mkdir(parents=True,exist_ok=True)
    def model(snapshot):
        b=BOARD[:[0,3,4,5][st]] if snapshot else []
        a,bet,inc,num=(actor,price,increment,count) if snapshot else (pre[0],2,2,0)
        out=["river-gto-v1","mode custom 0 1","variant nlhe","utility chip_ev",
             "limits 256 1 1500000 350000000 128 100",
             f"state {a} {post[0]} {bet} {inc} {num} 2 0 1 1","straddle -1 0","rake 1 0 0 0",
             " ".join(["board",str(len(b)),*b]),"deck 5 "+" ".join(BOARD),f"seats {n}"]
        for i in range(n):
            committed,street,fold,l=(chips[i],paid[i],int(folded[i]),last[i]) if snapshot else (blinds[i],blinds[i],0,-1)
            out += [f"seat {stacks[i]-committed} {committed} {street} 0 {fold} {l} 1","hand 1 "+holes[i]]
        for i in range(4):
            cap=(count+(1 if next_size else 0)) if i==st else (3 if i<st else 0)
            out += [f"raises {i} {cap}"]
            if i<st:
                out += [f"bets {i} 6", f"sizes {i} 6 16"]
            elif i==st:
                # Do not add larger sizes than required by this specific line.
                sizes=([6,16] if st==0 else [6,18,42]) if family=="A" else ([6,16] if family=="B" else ([6,16,32] if st==0 else [6,18,42]))
                out += [f"bets {i} 6", f"sizes {i} "+" ".join(map(str,sizes))]
        if not snapshot:
            out += [f"posts {0 if n==2 else n-1} 0 1 1 2",*history]
        filename=stem.lower()+(".spot.gto" if snapshot else ".replay.gto")
        (folder/filename).write_text("\n".join(out)+"\n",encoding="utf-8")
        return f"../examples/{folder.name}/{filename}"
    return dict(id=stem,players=n,street=STREETS[st],line=family,replay=model(False),spot=model(True),
                pot=total, actor=actor, committed=chips, behind=[s-c for s,c in zip(stacks,chips)],
                street_committed=paid, folded=folded, current_bet=price, last_full_raise=increment,
                raises_this_street=count, board=BOARD[:[0,3,4,5][st]], legal=legal,
                ev=[(total if i==actor else 0)-c for i,c in enumerate(chips)], nash_conv=0,
                last_acted_price=[None if x==-1 else x for x in last], history=history)
def main():
    cases=[build(n,st,f) for n in range(2,9) for st in range(4) for f in "ABC"]
    (OUT/"action-lines.json").write_text(json.dumps(cases,indent=2)+"\n",encoding="utf-8")
if __name__=="__main__":
    main()
