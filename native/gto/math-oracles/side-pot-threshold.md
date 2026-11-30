# 八人桌的主池、边池与抓诈唬门槛

这三道补充题沿用[八人短码边池的回放](../tests/examples/river/eight-handed-short-stack-side-pot.replay.gto)。重设河牌下注者的 K♥9♣（价值牌）与 J♦T♦（诈唬牌）权重。下表在运行这三份新输入前按底池逐层解出。

河牌跟注前底池 237，座位 5 需跟 48。跟注后座位 5 和 7 的整手投入都为 122，座位 6 在翻牌已经全下，整手只投 18。主池含死钱，一共 77；两个深码玩家可争的边池为 2×(122−18)=208。

座位 6 的两副牌是 7♦8♦ 或 9♥9♠，最终均胜过两个深码玩家，所以座位 6 的净 EV 恒为 +59。座位 5 持 A♦Q♦ 或 K♠Q♠，两者都输给 K♥9♣、战胜 J♦T♦。设对方诈唬比例为 q。弃牌净收益为 −74，跟注净收益为 208q−122，二者相等的门槛是 q=48/208=3/13。加到 112 会被价值牌跟住，而诈唬牌可直接弃掉。

| 文件 | 价值与诈唬权重 | q | 座位 5 均衡动作 | EV(5) | EV(6) | EV(7) |
|---|---:|---:|---|---:|---:|---:|
| [side-pot-threshold-below.spot.gto](../tests/examples/river/side-pot-threshold-below.spot.gto) | 4:1 | 1/5 | 弃牌 | −74 | +59 | +38 |
| [side-pot-threshold-equal.spot.gto](../tests/examples/river/side-pot-threshold-equal.spot.gto) | 10:3 | 3/13 | 弃牌和跟注等值；不指定两者的概率 | −74 | +59 | +38 |
| [side-pot-threshold-above.spot.gto](../tests/examples/river/side-pot-threshold-above.spot.gto) | 2:3 | 3/5 | 跟注 | +2.8 | +59 | −38.8 |

其他五个座位的净 EV 始终依次为 [−1,−2,−18,−2,0]。这里规定的是对手到达当前下注节点的范围。此前的可观察下注线由回放提供。
