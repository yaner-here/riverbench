#!/usr/bin/env python3
"""Local Study client for the native solver. Python 3.9+, no pip dependencies."""
import argparse
import itertools
import json
import math
from collections import Counter
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
RANKS = "23456789TJQKA"
SUITS = "cdhs"
CARDS = {r+s for r in RANKS for s in SUITS}
DECK = ["2c", "3d", "7h", "8s", "9c", "4d"]
PAIRS = ["AsAh", "KsKh", "QsQh", "JsJh", "TsTh", "AdAc", "KdKc", "QdQc", "JdJc"]
SECOND = ["5c6c", "5d6d", "5h6h", "5s6s", "TsJs", "TcJc", "ThJh", "TdJd", "AcKc"]

SOLVE_TIMEOUT = None

class InputError(Exception):
    def __init__(self, text, code="invalid_input"):
        super().__init__(text)
        self.code = code

def check(condition, message):
    if not condition:
        raise InputError(message)

def cards(value):
    value = value.split() if isinstance(value, str) else value
    check(isinstance(value, list) and all(c in CARDS for c in value), "无效牌码")
    check(len(set(value)) == len(value), "牌码重复")
    return value

def start(form):
    n = int(form["seats"])
    check(n in (2,3,4,6,8,9), "无效桌型")
    variant = form["variant"]
    check(variant in ("nlhe","plo4","plo5"), "无效牌种")
    depth, bb = int(form["depth"]), int(form["bb"])
    check(2 <= depth <= 500 and 2 <= bb <= 1000 and bb % 2 == 0, "深度或大盲无效")
    deck = cards(form["deck"])
    check(not deck or len(deck) >= 5, "从翻前开始回放时，受限牌堆至少需要五张牌")
    sbseat, bbseat = (0,1) if n == 2 else (1,2)
    post = (bbseat+1)%n
    entries = form["ranges"]
    check(len(entries)==n, "每个座位需要一行范围")
    seats = []
    for i, line in enumerate(entries):
        paid = bb if i==bbseat else bb//2 if i==sbseat else 0
        rng = []
        for item in line.split(","):
            combo, _, weight = item.strip().partition("@")
            hand = cards([combo[k:k+2] for k in range(0,len(combo),2)])
            check(len(hand)=={"nlhe":2,"plo4":4,"plo5":5}[variant], "底牌张数错误")
            weight = float(weight or "1")
            check(math.isfinite(weight) and weight>0, "权重必须为正数")
            rng.append(dict(cards=hand,weight=weight))
        seats.append(dict(behind=depth*bb-paid,committed=paid,street_committed=paid,dead_committed=0,
                          folded=False,last_acted_price=None,range=rng))
    return dict(actor=post,board=[],current_bet=bb,last_full_raise=bb,raises_this_street=0,
                external_dead_pot=0,seats=seats,pot=bb+bb//2), (0,sbseat,bbseat,bb//2,bb)

def positive_integer(value, label):
    # The browser sends decimal text to preserve large integer budgets.
    if isinstance(value, str):
        value = value.strip()
        check(value.isascii() and value.isdecimal(), f"{label}需要整数")
        value = int(value)
    elif isinstance(value, float) and value.is_integer() and value <= 2**53-1:
        value = int(value)
    check(type(value) is int and 0 < value < 2**64, f"{label}需要 64 位正整数")
    return value

def work_limit(value):
    if value is None or isinstance(value, str) and value.strip() in ("", "unlimited"):
        return "unlimited"
    return positive_integer(value, "工作量上限")

def target_value(value):
    if value is None or isinstance(value, str) and value.strip() in ("", "none"):
        return None
    check(type(value) in (int, float, str), "NashConv 目标需要非负有限数")
    try:
        number = float(value)
    except (OverflowError, ValueError):
        raise InputError("NashConv 目标需要非负有限数")
    check(math.isfinite(number) and number >= 0, "NashConv 目标需要非负有限数")
    text = str(value).strip()
    check(len(text.split()) == 1, "NashConv 目标需要单个数值")
    return text

def encode(form, state, reduced=False, future_betting=False):
    bb = int(form["bb"])
    first = 1 if not reduced else 0
    seats, board = state["seats"], state["board"]
    deck = cards(form["deck"])
    iterations = positive_integer(form["iterations"], "迭代次数")
    work = work_limit(form.get("max_work"))
    target = target_value(form.get("target_nash_conv"))
    current = 0 if not board else len(board)-2
    active = state["actor"] if state["actor"] is not None else -1
    rows = ["river-gto-v1",f"mode custom 0 {bb}","variant "+form["variant"],"utility chip_ev",
            f"limits {iterations} 1 175000 {work} 128 12000 250000",
            f"state {active} {first} {state['current_bet']} {state['last_full_raise']} {state['raises_this_street']} {bb} {state['external_dead_pot']} 1 1",
            "board "+" ".join(map(str,[len(board)]+board)), "deck "+" ".join(map(str,[len(deck)]+deck)),
            f"seats {len(seats)}"]
    if target is not None:
        rows.append(f"target_nash_conv {target}")
    for s in seats:
        rows.append("seat "+" ".join(map(str,[s["behind"],s["committed"],s["street_committed"],s["dead_committed"],int(s["folded"]),
                         -1 if s["last_acted_price"] is None else s["last_acted_price"],len(s["range"])])))
        rows.extend("hand "+str(h["weight"])+" "+" ".join(h["cards"]) for h in s["range"])
    for st in range(4):
        playable = form.get("_replay") or st==current or (future_betting and st>current)
        cap = int(form.get("raises", 2))
        check(0<=cap<=4,"每街激进行动上限超过 4")
        rows.append(f"raises {st} {cap if playable else 0}")
        if playable:
            rows.extend([f"bets {st} 50% 100% allin",f"sizes {st} 50% 100% allin"])
    return rows

def run(command, text, algorithm="cfr_plus"):
    argv=[str(CLI),command,"-"]
    if command in ("compact","solve"):
        argv+=["--algorithm",algorithm,"--initial-street-only"]
    try:
        r=subprocess.run(argv,input="\n".join(text)+"\n",text=True,capture_output=True,
                         timeout=SOLVE_TIMEOUT if command in ("compact", "solve") else None)
    except subprocess.TimeoutExpired:
        raise InputError(f"本地 Study 求解达到服务端设置的 {SOLVE_TIMEOUT:g} 秒超时。", "timeout")
    except FileNotFoundError:
        raise InputError("找不到 river-gto，请先执行 make")
    data=json.loads(r.stderr if r.returncode else r.stdout)
    if r.returncode:
        code = data.get("code","invalid_input")
        message = data.get("message","求解失败")
        if code == "budget_exceeded":
            message += ("。可调高工作量上限或留空。" if "work" in message.lower() else
                        "。可缩小手牌范围、减少下注尺度或选择抽样过牌模式。")
        raise InputError(message,code)
    return data

def replay(form):
    s,posts=start(form)
    rows=encode({**form,"_replay":True},s)
    rows.append("posts "+" ".join(map(str,posts)))
    path=form.get("path",[])
    check(isinstance(path,list) and len(path)<=128,"回放深度超过上限")
    for item in path:
        if item["kind"]=="deal":
            rows.append("deal "+" ".join(cards(item["cards"])))
        else:
            kind=item["kind"]
            check(kind in ("check","call","fold","raise_to"),"无效动作")
            rows.append(f"play {int(item['seat'])} {kind}"+(f" {int(item['to'])}" if kind=="raise_to" else ""))
    return run("replay",rows)

def strength(hand, board, variant):
    # Deterministic ordering only for scaling a representative opponent's range.
    if not board:
        r=sorted((RANKS.index(c[0]) for c in hand),reverse=True)
        return (int(r[0]==r[1]),r[0]+r[1],int(hand[0][1]==hand[1][1]),r[0])
    if variant=="nlhe":
        subsets=itertools.combinations(hand+board,5)
    else:
        subsets=(h+b for h in itertools.combinations(hand,2) for b in itertools.combinations(board,3))
    def rank(five):
        ranks=sorted([RANKS.index(c[0]) for c in five],reverse=True)
        flush=len({c[1] for c in five})==1
        groups=sorted(((v,k) for k,v in Counter(ranks).items()),reverse=True)
        straight=(ranks[0] if len(set(ranks))==5 and ranks[0]-ranks[-1]==4 else
                  3 if ranks==[12,3,2,1,0] else -1)
        category=(8 if flush and straight>=0 else 7 if groups[0][0]==4 else 6 if groups[0][0]==3 and groups[1][0]==2
                  else 5 if flush else 4 if straight>=0 else 3 if groups[0][0]==3 else 2 if groups[1][0]==2 else 1 if groups[0][0]==2 else 0)
        return (category,(straight,) if category in (4,8) else tuple(k for _,k in groups))
    return max(rank(x) for x in subsets)

def reduce_opponents(s, variant):
    actor=s["actor"]
    seats=s["seats"]
    opponents=[i for i,x in enumerate(seats) if i!=actor and not x["folded"]]
    # Prefer a covering live bettor when facing a wager.
    other=max(opponents,key=lambda i:(seats[i]["street_committed"],seats[i]["behind"]>0,-((i-actor)%len(seats))))
    hero=dict(seats[actor])
    rival=dict(seats[other])
    m=len(opponents)
    grouped={}
    for h in rival["range"]:
        score=strength(h["cards"],s["board"],variant)
        grouped.setdefault(score,[]).append(h)
    total=sum(h["weight"] for h in rival["range"])
    cdf=0.
    rival["range"]=[]
    for score in sorted(grouped):
        group=grouped[score]
        mass=sum(h["weight"] for h in group)
        low=cdf; cdf=min(1,cdf+mass/total)
        weight=cdf**m-low**m
        rival["range"].extend({**h,"weight":weight*h["weight"]/mass} for h in group if weight>0)
    # Prior contributions from omitted seats stay in the public pot.
    external=s["external_dead_pot"]+sum(x["committed"] for i,x in enumerate(seats) if i not in (actor,other))
    high=max(hero["street_committed"],rival["street_committed"])
    return {**s,"external_dead_pot":external,"actor":0,"current_bet":high,"seats":[hero,rival]},[actor,other]

def solve_form(form):
    s=replay(form)
    check(s["actor"] is not None,"当前位置没有待决策座位")
    mode=form["mode"]
    continuation = form.get("continuation", "betting")
    check(continuation in ("betting","checkdown","sampled"), "无效后续街设置")
    if mode=="auto":
        active=[x for x in s["seats"] if not x["folded"]]
        if s["board"] and len(active)==2 and continuation=="betting":
            compact_ok = all(len(x["range"])<=1 for x in s["seats"] if x["folded"])
            mode="compact" if compact_ok and math.prod(len(x["range"]) for x in active)<=1024 else "cfr_plus"
        else:
            mode="cfr_plus"
    check(mode in ("fast","single","compact","cfr","cfr_plus","dcfr"),"无效模式")
    approx=mode in ("fast","single")
    if mode=="fast":
        check(not s["board"] and form["variant"]=="nlhe","快速翻前模式适用 NLHE 翻前现金局")
    if mode=="single":
        check(bool(s["board"]),"单街模式适用翻后局面")
    mapping=list(range(len(s["seats"])))
    opponents=sum(not x["folded"] for x in s["seats"])-1
    if approx:
        s,mapping=reduce_opponents(s,form["variant"])
    if mode=="compact":
        if opponents!=1 or not s["board"]:
            raise InputError("Compact 需要翻后恰好两名未弃牌玩家（包括已全下者）","unsupported_mode")
        if any(len(seat["range"])>1 for seat in s["seats"] if seat["folded"]):
            raise InputError("Compact 无法保留已弃牌座位的多组合阻断效应，请选择全树模式","unsupported_mode")
    algorithm=mode if mode in ("dcfr","cfr") else "cfr_plus"
    command="compact" if mode=="compact" else "solve"
    if mode=="compact" and continuation=="sampled":
        raise InputError("抽样过牌需要全树模式","unsupported_mode")
    if approx:
        continuation = "checkdown"
    samples = 128 if continuation=="sampled" and len(s["board"])<5 else 0
    rows = encode(form,s,reduced=approx,future_betting=continuation=="betting")
    exact_checkdown = command == "solve" and continuation == "checkdown" and len(s["board"]) < 5
    if exact_checkdown:
        rows.append("checkdown_exact 1")
    if samples:
        rows.append(f"checkdown_samples {samples}")
    r=run(command,rows,algorithm)
    return dict(result=r,mode=mode,seat_map=mapping,opponents=opponents,approximate=approx or bool(samples),representative_opponent=approx,
                continuation=continuation,checkdown_samples=samples,checkdown_exact=exact_checkdown,runout_deck_size=len(cards(form["deck"])) or 52)

def examples(n, variant):
    if variant=="nlhe":
        return [PAIRS[i]+","+SECOND[i] for i in range(n)]
    # Deterministic, mutually compatible small Omaha ranges on the chosen deck.
    pool=[r+s for r in reversed(RANKS) for s in SUITS if r+s not in DECK]
    count=4 if variant=="plo4" else 5
    return ["".join(pool[i*count:(i+1)*count]) for i in range(n)]

class HTTP(BaseHTTPRequestHandler):
    def send(self,status,data,mime="application/json; charset=utf-8"):
        if isinstance(data,(dict,list)):
            data=json.dumps(data,ensure_ascii=False,allow_nan=False).encode()
        self.send_response(status);self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)));self.end_headers();self.wfile.write(data)
    def do_GET(self):
        if self.path=="/":
            self.send(200,(ROOT/"study"/"index.html").read_bytes(),"text/html; charset=utf-8")
        elif self.path=="/api/defaults":
            self.send(200,{v:{n:examples(n,v) for n in (2,3,4,6,8,9)} for v in ("nlhe","plo4","plo5")})
        else:self.send(404,{"message":"not found"})
    def do_POST(self):
        try:
            length=int(self.headers.get("Content-Length",0));check(0<length<250000,"输入过大")
            form=json.loads(self.rfile.read(length))
            if self.path=="/api/replay":self.send(200,replay(form))
            elif self.path=="/api/solve":self.send(200,solve_form(form))
            else:self.send(404,{"message":"not found"})
        except (InputError,ValueError,KeyError,TypeError,IndexError) as e:
            self.send(400,{"code":getattr(e,"code","invalid_input"),"message":str(e)})
if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--port",type=int,default=8765)
    parser.add_argument("--cli",type=Path,default=ROOT/"build"/"river-gto")
    parser.add_argument("--solve-timeout", type=float, metavar="SECONDS",
                        help="wall-clock limit for each solver process (default: no timeout)")
    args=parser.parse_args();CLI=args.cli.resolve()
    if args.solve_timeout is not None and (not math.isfinite(args.solve_timeout) or args.solve_timeout <= 0):
        parser.error("--solve-timeout must be a positive finite number of seconds")
    SOLVE_TIMEOUT=args.solve_timeout
    print(f"Study at http://127.0.0.1:{args.port}",flush=True)
    HTTPServer(("127.0.0.1",args.port),HTTP).serve_forever()
