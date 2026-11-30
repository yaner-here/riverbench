"""Independent two-player river policy evaluator. Only Python's standard library."""
from collections import Counter
from itertools import combinations

RANKS = "23456789TJQKA"


def rank_five(cards):
    ranks = sorted((RANKS.index(c[0])+2 for c in cards), reverse=True)
    groups = sorted(((n, r) for r, n in Counter(ranks).items()), reverse=True)
    flush = all(c[1] == cards[0][1] for c in cards)
    top = 5 if ranks == [14, 5, 4, 3, 2] else ranks[0]
    straight = len(groups) == 5 and (ranks[0]-ranks[-1] == 4 or top == 5)
    if straight and flush: return (8, top)
    if groups[0][0] == 4: return (7, groups[0][1], groups[1][1])
    if [n for n, _ in groups] == [3, 2]: return (6, groups[0][1], groups[1][1])
    if flush: return (5, *ranks)
    if straight: return (4, top)
    category = 3 if groups[0][0]==3 else 2 if groups[1][0]==2 else 1 if groups[0][0]==2 else 0
    return (category, *(r for _,r in groups))


def cards(hand):
    return (hand[:2], hand[2:])


def audit(policy, ranges, board, pot, numeric_tolerance=1e-10):
    """policy[public history][canon(combo)] gives action -> behavioral probability."""
    hands = [[("".join(sorted(cards(h))), w) for h,w in seat] for seat in ranges]
    card_sets = {h: set(cards(h)) for seat in hands for h,_ in seat}
    ranks = {h:max(map(rank_five, combinations(tuple(board)+cards(h),5))) for h in card_sets}
    total = sum(x*y for h,x in hands[0] for k,y in hands[1] if card_sets[h].isdisjoint(card_sets[k]))
    for hist, rows in policy.items():
        actor = (hist.count("/")+1)%2 if hist else 0
        assert rows.keys()=={h for h,_ in hands[actor]}
        for mix in rows.values():
            assert min(mix.values())>=0 and abs(sum(mix.values())-1)<numeric_tolerance

    root_q = {}
    def value(hero, best_response):
        result=0.0
        for hand,prior in hands[hero]:
            opponents=[(k,w) for k,w in hands[1-hero] if card_sets[k].isdisjoint(card_sets[hand])]
            def node(history, actor, puts, reaches):
                # Integrate all compatible unknown opponent cards before maximizing.
                values={}
                menu=next(iter(policy[history].values()))
                for act in menu:
                    next_reach = (reaches if actor==hero else
                                  [(k,w*policy[history][k][act]) for k,w in reaches])
                    if act=="fold":
                        paid=pot/2+puts[actor]
                        v=(-paid if actor==hero else paid)*sum(w for _,w in next_reach)
                    elif act=="call" or (act=="check" and history):
                        paid=pot/2+max(puts)
                        v=sum(w*paid*((ranks[hand]>ranks[k])-(ranks[hand]<ranks[k])) for k,w in next_reach)
                    else:
                        next_put=puts.copy()
                        if act.startswith("raise_to:"): next_put[actor]=int(act.split(":")[1])
                        child=(history+"/" if history else "")+str(actor)+":"+act
                        v=node(child,1-actor,next_put,next_reach)
                    values[act]=v
                if not history and hero==0 and not best_response:
                    weight=sum(w for _,w in reaches)
                    if weight>0:
                        root_q[hand]={a:v/weight for a,v in values.items()}
                if actor!=hero: return sum(values.values())
                if best_response: return max(values.values())
                return sum(policy[history][hand][a]*v for a,v in values.items())
            result += prior*node("",0,[0,0],opponents)
        return result/total

    ev=[value(i,False) for i in (0,1)]
    br=[value(i,True) for i in (0,1)]
    assert abs(sum(ev)) < numeric_tolerance*pot*8
    assert all(b>=e-numeric_tolerance*pot*8 for b,e in zip(br,ev))
    # At the root, choose a hand that bets despite very low showdown equity
    # against the actual opposing calling strategy, including combo blockers.
    bluffs=[]
    for hand,_ in hands[0]:
        opp=[(k,w) for k,w in hands[1] if card_sets[k].isdisjoint(card_sets[hand])]
        def equity(reaches):
            z=sum(w for _,w in reaches)
            return sum(w*((ranks[hand]>ranks[k])+.5*(ranks[hand]==ranks[k])) for k,w in reaches)/z
        for a,freq in policy[""][hand].items():
            if not a.startswith("raise_to:") or freq<.1: continue
            facing=policy["0:"+a]
            calls=[(k,w*facing[k]["call"]) for k,w in opp]
            if sum(w for _,w in calls)<1e-5: continue
            eq=equity(calls)
            if eq<=.1 and equity(opp)<.45:
                bluffs.append(dict(hand=hand,history="",action=a,frequency=freq,showdown_equity=equity(opp),
                                   equity_vs_call=eq,opponent_call_frequency=sum(w for _,w in calls)/sum(w for _,w in opp)))
    example=min(bluffs,key=lambda b:(b["equity_vs_call"],b["showdown_equity"],-b["frequency"]),default=None)
    return dict(ev=ev,br=br,nash_conv=sum(br)-sum(ev),bluff=example,root_action_evs=root_q)
