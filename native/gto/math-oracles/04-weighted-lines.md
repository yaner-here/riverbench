# 7 个跨街加权范围局面

座位从 0 编号，除 ICM 题外数字单位为筹码。EV 是整手净收益，最佳响应只利用本人的底牌和公开信息。

### eight-handed-short-stack-side-pot · 八人短码全下，河牌边池争夺

输入 `examples/replays/range-lines/eight-handed-short-stack-side-pot.spot.gto`。

决策点：公共牌 9d 6c 5d Kc 2h，座位 5 行动。整手投入 [1, 2, 18, 2, 0, 74, 18, 122]，底池 237。

枚举 8 个兼容联合底牌与 8 个联合底牌/有序发牌组合，把 32 个终局对各座位的筹码净收益按机会概率聚合到 12 个行动序列组合。使用证书中的策略求加权期望；针对每个玩家按其自己的信息集取最佳响应。证书用有理数精确核算。 短码必胜主池 77。面对下注者的价值牌与空气牌权重 2∶1，两种抓诈唬牌跟注净值均为 208/3−122=−158/3，大于弃牌 −74。

根信息集概率如下；附属证书列出每个信息集的完整策略。概率表示一组可验证的策略，可存在其他均衡策略。

逐座净 EV 为 **[-1, -2, -18, -2, 0, -158/3, 59, 50/3]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：fold, call, raise_to:112。

| 根底牌 | 一组策略的动作概率 |
|---|---|
| AdQd | fold 0，call 1，raise_to:112 0 |
| KsQs | fold 0，call 1，raise_to:112 0 |

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| KsQs | fold -74，call -158/3，raise_to:112 -286/3 |
| AdQd | fold -74，call -158/3，raise_to:112 -286/3 |

全树信息集策略与有理数证书见 [eight-handed-short-stack-side-pot](certificates/eight-handed-short-stack-side-pot.json)。

### five-handed-monotone-flop · 五人同花翻牌，河牌阻挡与抓诈唬

输入 `examples/replays/range-lines/five-handed-monotone-flop.spot.gto`。

决策点：公共牌 Ac Tc 5c Td 2s，座位 1 行动。整手投入 [14, 30, 0, 52, 6]，底池 102。

枚举 8 个兼容联合底牌与 8 个联合底牌/有序发牌组合，把 32 个终局对各座位的筹码净收益按机会概率聚合到 22 个行动序列组合。使用证书中的策略求加权期望；针对每个玩家按其自己的信息集取最佳响应。证书用有理数精确核算。 KcQc 与对手 QcJc 冲突，使根底牌的后验变为 1/11、4/11、6/11。只有 KcQc 跟注：其收益 −32/3 高于弃牌 −30；余两种跟注仅得 −94/3。于是 (1/11)(−32/3)+(10/11)(−30)=−932/33。

根信息集概率如下；附属证书列出每个信息集的完整策略。概率表示一组可验证的策略，可存在其他均衡策略。

逐座净 EV 为 **[-14, -932/33, 0, 1592/33, -6]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：fold, call, raise_to:60。

| 根底牌 | 一组策略的动作概率 |
|---|---|
| KcQc | fold 0，call 1，raise_to:60 0 |
| Ts9s | fold 1，call 0，raise_to:60 0 |
| AdJh | fold 1，call 0，raise_to:60 0 |

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| AdJh | fold -30，call -94/3，raise_to:60 -63 |
| Ts9s | fold -30，call -94/3，raise_to:60 -63 |
| KcQc | fold -30，call -32/3，raise_to:60 -36 |

全树信息集策略与有理数证书见 [five-handed-monotone-flop](certificates/five-handed-monotone-flop.json)。

### four-handed-blind-squeeze · 四人挤压底池，低对子翻牌的过牌加注

输入 `examples/replays/range-lines/four-handed-blind-squeeze.spot.gto`。

决策点：公共牌 7s 7c 2d，座位 2 行动。整手投入 [1, 70, 38, 6]，底池 115。

枚举 6 个兼容联合底牌与 36 个联合底牌/有序发牌组合，把 216 个终局对各座位的筹码净收益按机会概率聚合到 183 个行动序列组合。使用证书中的策略求加权期望；针对每个玩家按其自己的信息集取最佳响应。证书用有理数精确核算。 7h6h 总跟，KsJs 总弃，QsQh 按 40/501 跟注。给定对手对后续发牌的均衡策略，QQ 的跟注和弃牌净值恰好同为 −38。把每副牌的条件值按 1/3、1/2、1/6 加权计算该座净收益。

根信息集概率如下；附属证书列出每个信息集的完整策略。概率表示一组可验证的策略，可存在其他均衡策略。

逐座净 EV 为 **[-1, 310651967/9448526, -244512285/9448526, -6]**。逐座最佳响应与该向量完全相同，NashConv = 0。

逐座净 EV 十进制近似：[-1.0, 32.878352, -25.878352, -6.0]。

根合法动作：fold, call。

| 根底牌 | 一组策略的动作概率 |
|---|---|
| 7h6h | fold 0，call 1 |
| QsQh | fold 461/501，call 40/501 |
| KsJs | fold 1，call 0 |

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| KsJs | fold -38，call -1656636/28289 |
| QsQh | fold -38，call -38 |
| 7h6h | fold -38，call -15448879/9448526 |

全树信息集策略与有理数证书见 [four-handed-blind-squeeze](certificates/four-handed-blind-squeeze.json)。

### heads-up-delayed-bet · 两人延迟下注，转牌过牌加注后的河牌

输入 `examples/replays/range-lines/heads-up-delayed-bet.spot.gto`。

决策点：公共牌 Kh 8h 2c 8d 3h，座位 1 行动。整手投入 [32, 14]，底池 46。

枚举 9 个兼容联合底牌与 9 个联合底牌/有序发牌组合，把 36 个终局对各座位的筹码净收益按机会概率聚合到 24 个行动序列组合。使用证书中的策略求加权期望；针对每个玩家按其自己的信息集取最佳响应。证书用有理数精确核算。 QhJh 和 8c7c 跟注各得 0，均优于弃牌 −14；KcJd 跟注得 −64/3，故弃。后者恰好占一半，所以本座位整手净值 −7。

根信息集概率如下；附属证书列出每个信息集的完整策略。概率表示一组可验证的策略，可存在其他均衡策略。

逐座净 EV 为 **[7, -7]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：fold, call, raise_to:48。

| 根底牌 | 一组策略的动作概率 |
|---|---|
| QhJh | fold 0，call 1，raise_to:48 0 |
| 8c7c | fold 0，call 1，raise_to:48 0 |
| KcJd | fold 1，call 0，raise_to:48 0 |

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| KcJd | fold -14，call -64/3，raise_to:48 -139/3 |
| 8c7c | fold -14，call 0，raise_to:48 -5 |
| QhJh | fold -14，call 0，raise_to:48 -5 |

全树信息集策略与有理数证书见 [heads-up-delayed-bet](certificates/heads-up-delayed-bet.json)。

### seven-handed-cold-four-bet · 七人冷四次下注底池，四连张河牌

输入 `examples/replays/range-lines/seven-handed-cold-four-bet.spot.gto`。

决策点：公共牌 Qs Jh 9s Tc 2d，座位 6 行动。整手投入 [1, 2, 0, 6, 130, 0, 100]，底池 239。

枚举 9 个兼容联合底牌与 9 个联合底牌/有序发牌组合，把 36 个终局对各座位的筹码净收益按机会概率聚合到 24 个行动序列组合。使用证书中的策略求加权期望；针对每个玩家按其自己的信息集取最佳响应。证书用有理数精确核算。 AhKd 用顺子做价值加注；AdAc 与 JsJd 的跟注净收益均为 −130，低于弃牌 −100。在所列策略中，加注和弃牌对这两种弱牌同值，JsJd 承担了部分诈唬频率。无差异单独成立并不表示可任意改变两手的总诈唬率。

根信息集概率如下；附属证书列出每个信息集的完整策略。概率表示一组可验证的策略，可存在其他均衡策略。

逐座净 EV 为 **[-1, -2, 0, -6, -4209/329, 0, 7170/329]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：fold, call, raise_to:90。

| 根底牌 | 一组策略的动作概率 |
|---|---|
| AhKd | fold 0，call 0，raise_to:90 1 |
| AdAc | fold 1，call 0，raise_to:90 0 |
| JsJd | fold 149/329，call 0，raise_to:90 180/329 |

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| JsJd | fold -100，call -130，raise_to:90 -100 |
| AdAc | fold -100，call -130，raise_to:90 -100 |
| AhKd | fold -100，call 112，raise_to:90 47240/329 |

全树信息集策略与有理数证书见 [seven-handed-cold-four-bet](certificates/seven-handed-cold-four-bet.json)。

### six-handed-squeeze-overcall · 六人挤压底池，三家走到转牌

输入 `examples/replays/range-lines/six-handed-squeeze-overcall.spot.gto`。

决策点：公共牌 Ah Qd 7d Js，座位 1 行动。整手投入 [1, 38, 68, 0, 6, 68]，底池 181。

枚举 8 个兼容联合底牌与 32 个联合底牌/有序发牌组合，把 1344 个终局对各座位的筹码净收益按机会概率聚合到 1320 个行动序列组合。使用证书中的策略求加权期望；针对每个玩家按其自己的信息集取最佳响应。证书用有理数精确核算。 转牌 KdTd 已成顺子，AsQc 为两对。两种手牌以 2∶1 出现；评价一次加注或跟注都要包括两位实际对手随后行动以及剩余河牌。

根信息集概率如下；附属证书列出每个信息集的完整策略。概率表示一组可验证的策略，可存在其他均衡策略。

逐座净 EV 为 **[-1, 3535120725430378079/30845908674746550, -1429774602862279/22255345364175, 0, -6, -267506353028006707/6169181734949310]**。逐座最佳响应与该向量完全相同，NashConv = 0。

逐座净 EV 十进制近似：[-1.0, 114.605822, -64.244099, 0.0, -6.0, -43.361724]。

根合法动作：fold, call, raise_to:84。

| 根底牌 | 一组策略的动作概率 |
|---|---|
| KdTd | fold 0，call 0，raise_to:84 1 |
| AsQc | fold 0，call 4970499013/10704831825，raise_to:84 5734332812/10704831825 |

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| AsQc | fold -38，call -12387679/960498，raise_to:84 -12387679/960498 |
| KdTd | fold -38，call 100.7539122（原分数见 JSON），raise_to:84 1833864372913731127/10281969558248850 |

全树信息集策略与有理数证书见 [six-handed-squeeze-overcall](certificates/six-handed-squeeze-overcall.json)。

### three-way-turn-lead · 三人转牌领打，听牌的跟注与半诈唬

输入 `examples/replays/range-lines/three-way-turn-lead.spot.gto`。

决策点：公共牌 Qs Jd 4s 2c，座位 1 行动。整手投入 [28, 14, 14]，底池 56。

枚举 4 个兼容联合底牌与 16 个联合底牌/有序发牌组合，把 1248 个终局对各座位的筹码净收益按机会概率聚合到 1199 个行动序列组合。使用证书中的策略求加权期望；针对每个玩家按其自己的信息集取最佳响应。证书用有理数精确核算。 全局阻挡使行动者两手出现概率分别为 20/23 与 3/23。AhQc 选择弃牌得 −14；JsTs 的跟注和加注在本组均衡下同得 7，所以座位 1 的整体 EV=(20×(−14)+3×7)/23=−259/23。

根信息集概率如下；附属证书列出每个信息集的完整策略。概率表示一组可验证的策略，可存在其他均衡策略。

逐座净 EV 为 **[501077/38663, -259/23, -65698/38663]**。逐座最佳响应与该向量完全相同，NashConv = 0。

根合法动作：fold, call, raise_to:42。

| 根底牌 | 一组策略的动作概率 |
|---|---|
| AhQc | fold 1，call 0，raise_to:42 0 |
| JsTs | fold 0，call 3/8，raise_to:42 5/8 |

| 根底牌 | 强制行动一次、随后沿用此策略的净 EV |
|---|---|
| JsTs | fold -14，call 7，raise_to:42 7 |
| AhQc | fold -14，call -1129193/38500，raise_to:42 -1250869/28000 |

全树信息集策略与有理数证书见 [three-way-turn-lead](certificates/three-way-turn-lead.json)。

