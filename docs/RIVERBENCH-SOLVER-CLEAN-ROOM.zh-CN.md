# RiverBench 求解器黑盒复刻规格

适用对象是 RiverBench 自有的 `river-gto` 命令行和 Study 网页求解功能。复刻以相同牌局输入得到的合法动作、策略、价值和失败行为为验收对象。下文给出了可执行的三人样例和多人验收矩阵，实现方式由实现者决定。

## 1. 求解模式和人数

**座位数**是模型保留的总座位数，含已弃牌和全下座位。**在池人数**按尚未弃牌的座位计数，全下玩家仍可争夺有资格赢取的底池。牌局只有在存在待决策时才会产生策略行。

| 入口 | 翻前 | 翻牌、转牌、河牌 | 多人处理方式 |
| --- | --- | --- | --- |
| 原生 `solve` | 2–10 座，可保留 3 人及以上 | 2–10 座，可保留 3 人及以上 | 为模型中每名实际行动者保留独立座位、范围、行动和收益。枚举输入定义的有限博弈树 |
| 原生 `compact` | 翻前输入超出范围 | 2–10 座，起点必须恰好两人未弃牌 | 给定双方范围和下注树，可计算后续公共牌与街。其他座位可保留已投入筹码及允许的死牌信息 |
| 原生 `replay` | 可回放到翻前待决策点 | 可回放至任一翻后待决策点 | 输出公开局面和合法动作。行为与相同模型下的求解入口一致 |

总座位校验上限是 10。每个输入还必须有合法且互斥的底牌和公共牌。例如标准 52 张牌中，完整公共牌加上 10 副五张底牌需要 55 张牌，因此 10 人全部持牌的 PLO5 模型无法完整发牌。

`solve` 的全树针对**输入指定的范围、牌堆和下注菜单**。原生接口接受某个街的起点，也可在该街的行动中途起算。资源上限涉及树节点、搜索工作量、深度、联合底牌或策略单元。大范围、多尺寸和早街起算可以触发限制，即使座位数合法。有限迭代返回候选策略，多人模型的策略质量应结合最佳响应指标判断。

`solve` 把兼容的底牌发牌、公开发牌和行动展开成通用显式博弈树，适用于翻前和多人模型。`compact` 为双人翻后局面保留公共发牌与行动树，在各节点按双方底牌范围计算策略和价值，从而减少显式展开底牌组合的开销。两者都能计算模型规定的后续街和单方最佳响应。Compact 还可报告条件摊牌胜率。六人桌开局、翻后两人仍在池可以用任一模式。若翻后还有三人，显式全树入口是 `solve`。

## 2. 原生接口的输入与结果

### 牌局输入

| 项目 | 行为 |
| --- | --- |
| 牌种 | 支持 NLHE、PLO4、PLO5。NLHE 从可用的 7 张牌取最佳 5 张。PLO4/PLO5 恰好用 2 张底牌与 3 张公共牌 |
| 起始街 | 公共牌数量 `0 / 3 / 4 / 5` 分别表示翻前、翻牌、转牌、河牌。可提供限制后的后续发牌集合 |
| 公开状态 | 提供座位次序、首行动者、剩余筹码、整手及本街已投入、死钱、弃牌标记、当前跟注价和最近完整加注等。筹码用整数单位，另给出每 BB 对应的筹码单位 |
| 底牌范围 | 每座位可给出具体组合及正权重。公共牌、各座底牌与后续发牌互斥。显式树要求各座位提供范围。Compact 的弃牌座位可省略范围，或提供一副确定的死牌 |
| 动作树 | 候选激进动作可用加到的筹码总额、底池比例或全下表示。每街可配置下注、加注次数及尺寸，翻前可为指定行动历史覆盖尺寸。合法性按行动顺序、筹码、最小加注、重新开放下注规则和 PLO 底池限额判断 |
| 收益 | 支持筹码 EV、带抽水的筹码 EV、ICM、PKO，以及线性筹码 EV 加赏金。锦标赛参数由模型显式给定，内置 ICM 最多接收 16 名剩余选手，含桌外筹码。结算包含主池、边池、退回未跟注筹码和分池的奇数筹码规则 |
| 节点锁定 | 可按座位、具体底牌或全部底牌、公开行动历史指定固定动作概率。固定节点按声明行动，其余决策按所选模式求解 |

牌局配置可采用已发布的牌桌预设，或使用自定义模型。预设会约束牌种、桌型和名义深度。自定义输入直接给出实际筹码，当前街的有效筹码由局面决定。

原生接口提供 `--profiles` 查询预设。`solve` 提供 CFR、CFR+、DCFR，`compact` 提供 CFR+、DCFR。

### 求解结果

- 返回模型和算法标识、迭代数、可用的规模统计，以及与动作顺序一一对应的概率。输出保留原有座位索引，策略行可通过座位、底牌和公开行动历史定位。
- `solve`、`compact` 返回逐座期望收益、单方最佳响应收益以及 NashConv。NashConv 是各座位单独改用最佳响应可增加的收益之和。Compact 还报告有定义的条件摊牌胜率。
- 策略行可含到达率、反事实到达率和条件动作 EV。条件动作 EV 表示在到达该决策时强制执行该动作一次，随后沿用报告策略的期望收益。零到达的条件值可为 `null`。
- 参数非法、牌局不一致、没有合法联合发牌、模式不适用或超预算时，应给出可辨别的失败。CLI 用非零退出码，网页可显示无法求解的状态。公共回放可验证路径及下一位行动者。

## 3. Study 网页的功能边界

Study 通过牌桌和筹码档位选择局面，使用行动轨及公共牌定位决策。内置桌型包括 2、3、4、6、8、9 人配置，具体档位与牌种取决于预设。按实际人数求解还需要可回放的行动路径，并受浏览器预算约束。

| 网页模式 | 可观察行为 |
| --- | --- |
| 快速翻前 CFR+ | 支持 NLHE 现金局的快速近似。多人局面使用一个代表对手与对手人数缩放 |
| 翻后单街 CFR+ | 可用于三人及以上底池的当前行动近似。当前行动者与代表对手各有一份范围，对手人数影响结果。独立为每个对手建模的场景使用全树入口 |
| 翻后 Compact | 只求解两个仍在池的座位，默认选择还会受范围规模和牌局条件影响。明确选择 Compact 后提交三人底池，应返回模式不适用的反馈 |
| 全树 CFR / CFR+ / DCFR | 翻前和翻后都可按真实座位建模。Study 选用少量代表底牌和有限尺寸。翻前或翻牌可选受限后续牌堆，网页全树的后续街采用过牌至摊牌。当前模型有 175,000 节点预算等限制 |
| 策略来源 | 用户可选缓存优先、仅查离线缓存或跳过缓存。结果应让用户看到其来源以及实际使用的模式。仅查缓存时，缺失结果保持未命中状态 |

## 4. 黑盒验收

先验证可手算的合法动作、结算及概率。确定性结算按筹码核对。对一般混合策略，可把两份策略分别冻结到同一模型评估，比较逐座 EV 和 NashConv。概率需落在 `[0,1]`，每条策略行的概率和应为 1，允许浮点舍入。

| 用例 | 应观察到的行为 |
| --- | --- |
| 3 人河牌，全部留在底池 | `solve` 成功，原生 `compact` 拒绝 |
| 6 人桌剩 BTN、BB | Compact 可接受仍保留六个座位的合法模型，并保留其他座位已进入底池的筹码 |
| 三人翻后含一名已全下玩家 | 全下座位没有待选动作，仍参与有资格赢取的底池。Compact 按三名未弃牌玩家拒绝 |
| 10 人 NLHE 有界模型，分别从四街开始 | `solve` 接受 10 个未弃牌座位。用不同底牌和合法牌堆检查每座位收益及动作 |
| 第 11 个座位 | 原生入口拒绝 |
| 短码全下形成边池 | 短码可赢主池。侧池只在符合该层贡献的未弃牌座位中分配，单人多投部分退还。检查结算与筹码守恒 |
| 有下注的街，候选加注低于最小合法尺寸 | 输出动作中排除非法尺寸。再设短码全下，检查其合法性及后续玩家的加注权 |
| 重牌、无合法发牌、非法回放或模型超预算 | 返回可区分的失败，合法输入仍可继续使用 |
| 三人 Study 局面 | 全树在预算内按实际座位求解。翻后单街模式可给出近似解，手选 Compact 时给出双人限制 |

### 可执行样例

保存为 `three-way-river.gto`。三人各已投入 10 筹码，河牌只允许过牌，座位 0 的一对 A 获得 30 筹码底池。

```text
river-gto-v1
mode custom 0 1
variant nlhe
utility chip_ev
limits 2 1 300000 30000000 128 100
state 0 0 0 1 0 1 0 1 1
straddle -1 0
rake 1 0 0 0
board 5 2c 3d 7h 8s 9c
deck 5 2c 3d 7h 8s 9c
seats 3
seat 90 10 0 0 0 -1 1
hand 1 As Ah
seat 90 10 0 0 0 -1 1
hand 1 Ks Kh
seat 90 10 0 0 0 -1 1
hand 1 Qs Qh
raises 0 0
raises 1 0
raises 2 0
raises 3 0
```

```sh
river-gto solve three-way-river.gto
river-gto compact three-way-river.gto
```

`solve` 返回三条过牌策略行，逐座净 EV 为 `[20, -10, -10]`。`compact` 返回错误，提示需要恰好两个未弃牌座位。

用同一模型扩展到 10 人时，追加七个相同筹码状态的座位，底牌依次为 `Js Jh`、`Ts Th`、`Ad Ac`、`Kd Kc`、`Qd Qc`、`Jd Jc`、`Td Tc`。保留五张候选牌，修改 `board` 及牌数即可构造翻后各街。翻前用 `board 0`，并把 `state` 的当前下注和最后一个座位本街投入都改为 1。这些输入可直接用于 `solve`。在河牌模型再加第 11 个座位，底牌用 `6d 6c`，应触发座位上限。

此次使用本地原生可执行文件复核了以上两条命令、10 人 NLHE 四街输入，以及 11 座拒绝。10 人样例使用固定底牌和有限牌堆，翻前提供弃牌或跟注，翻后三街只允许过牌。开放范围、多下注尺寸下的性能及多人收敛质量需用对应规模的牌例验收。

## 5. C++17 对外接口草案

复刻库可用以下 C++17 声明作为公开头文件。命令行、网页桥接和测试均可围绕这些数据类型调用求解器。类型名和签名属于复刻约定，底层库、编译器 ABI 和序列化格式由各集成方另行约定。

```cpp
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <variant>
#include <vector>

namespace riverbench::solver {

using Chips = std::int64_t;
using SeatId = std::size_t;
using Cards = std::vector<std::string>;  // Two-character card codes, e.g. "As".

enum class Variant { nlhe, plo4, plo5 };
enum class Mode { full_tree, compact };
enum class Algorithm { cfr, cfr_plus, dcfr };
enum class ActionKind { fold, check, call, raise_to };

struct Action {
    ActionKind kind;
    Chips to = 0;  // raise_to only. Total chips committed on this street.
};

struct PlayedAction { SeatId seat; Action action; };
struct DealCards { Cards cards; };
using History = std::vector<std::variant<PlayedAction, DealCards>>;

struct WeightedHand { Cards cards; double weight; };

struct Seat {
    Chips behind = 0;
    Chips committed = 0;
    Chips street_committed = 0;
    Chips dead_committed = 0;
    bool folded = false;
    std::optional<Chips> last_acted_price;
    std::vector<WeightedHand> range;
};

struct PublicState {
    Cards board;
    std::optional<SeatId> actor;
    Chips current_bet = 0;
    Chips last_full_raise = 0;
    std::size_t raises_this_street = 0;
    Chips external_dead_pot = 0;
};

struct ToChips { Chips to; };
struct PotFraction { double fraction; };
struct AllIn {};
using Size = std::variant<ToChips, PotFraction, AllIn>;

struct StreetSizing {
    std::vector<Size> bets, raises;
    std::optional<std::vector<Size>> oop_bets, ip_bets, oop_raises, ip_raises;
    std::optional<std::size_t> max_raises;
};

struct PreflopSizing { History history; std::vector<Size> raises; };
struct ActionWeight { Action action; double probability; };
struct NodeLock {
    SeatId seat;
    History history;
    std::optional<Cards> hand;  // Omitted to match every hand at this node.
    std::vector<ActionWeight> actions;
};

struct CashRake { double fraction; Chips cap; bool no_flop_no_drop; };
struct ChipEv { std::optional<CashRake> rake; };
struct Icm { std::vector<double> prizes; std::vector<Chips> off_table_stacks; };
struct Bounties {
    std::vector<double> by_seat;
    double cash_fraction;
    double progressive_value_factor;
};
struct Pko { Icm tournament; Bounties bounties; };
struct ChipEvPko { Bounties bounties; };
using Utility = std::variant<ChipEv, Icm, Pko, ChipEvPko>;

struct Preset { std::string id; double nominal_depth_bb; };
struct Straddle { SeatId seat; Chips amount; };

struct Problem {
    Variant variant = Variant::nlhe;
    PublicState state;
    std::vector<Seat> seats;
    Cards runout_deck;  // Empty uses the full standard deck.
    Chips chips_per_bb = 1;
    Chips minimum_bet = 1;
    SeatId postflop_first = 0;
    SeatId odd_chip_first = 0;
    std::optional<Straddle> live_straddle;
    bool allow_limp = true;
    bool allow_cold_call = true;
    std::array<StreetSizing, 4> sizing;  // Preflop, flop, turn, river.
    std::vector<PreflopSizing> preflop_overrides;
    std::vector<NodeLock> locks;
    Utility utility = ChipEv{};
    std::optional<Preset> preset;
};

struct Budget {
    std::size_t iterations;
    std::size_t threads = 1;
    std::optional<std::size_t> max_nodes, max_work, max_depth;
    std::optional<std::size_t> max_joint_hands, max_policy_cells;
};

struct SolveOptions {
    Mode mode;
    Algorithm algorithm;
    Budget budget;
    bool initial_street_only = false;
};

struct DecisionKey {
    SeatId seat;
    History history;
    Cards hand;
};

struct ActionStat {
    ActionWeight choice;
    std::optional<double> conditional_ev;
};

struct StrategyRow {
    DecisionKey decision;
    std::vector<ActionStat> actions;
    std::optional<double> reach, counterfactual_reach, showdown_equity;
};

enum class UtilityUnit { chips, prize };
struct Evaluation {
    std::vector<double> expected_utility_by_seat;
    std::vector<double> best_response_utility_by_seat;
    double nash_conv;
};

struct SolveResult {
    Mode mode;
    Algorithm algorithm;
    UtilityUnit utility_unit;
    std::size_t iterations_completed;
    Evaluation evaluation;
    std::vector<StrategyRow> strategy;
};

struct ForcedPosts {
    SeatId button, small_blind_seat, big_blind_seat;
    Chips small_blind, big_blind;
};

struct ReplayResult {
    PublicState state;
    std::vector<Seat> seats;
    Chips pot;
    std::vector<Action> legal_actions;
};

enum class ErrorCode {
    invalid_input, illegal_history, no_legal_deal,
    no_pending_decision, unsupported_mode, budget_exceeded
};
struct Error { ErrorCode code; std::string message; };
template<class T> using Result = std::variant<T, Error>;

[[nodiscard]] Result<std::vector<Action>> legal_actions(const Problem& spot);
[[nodiscard]] Result<ReplayResult> replay(
    const Problem& forced_start, const ForcedPosts& posts, const History& path);
[[nodiscard]] Result<SolveResult> solve(const Problem& spot, const SolveOptions& options);

}  // namespace riverbench::solver
```

### 调用约定

- `legal_actions` 接收当前局面，返回当前行动者按该局面尺寸菜单可选的动作。`raise_to` 同时表示本街首次下注和加注，`to` 一律是本街投入总额。跟注全下仍表示为 `call`。
- `replay` 从已记入强制投入的翻前状态推进公开历史。每次发牌只列本步新增的公共牌。成功结果保留原座位顺序，可用返回的公开状态和投入更新求解输入。回放根据公开信息校验路径，允许各座位省略底牌范围。
- `solve` 接受任一街的待决策快照及显式预算。全树可选 CFR、CFR+、DCFR，Compact 可选 CFR+、DCFR。Compact 在三人仍在池时返回 `unsupported_mode`。
- 座位索引从 0 开始并随输入顺序固定。策略历史相对于本次求解起点，根节点用空历史。策略行对应具体底牌。锁定根据动作标识匹配概率，调用方可先查询合法动作，再提交锁。
- `oop_*` 和 `ip_*` 省略时继承同街公共尺寸，显式空列表禁用对应动作类型。下注和加注候选最终仍受合法动作约束。`initial_street_only` 控制导出的策略行范围，后续发牌和行动仍按模型参与估值。
- 输出的筹码 EV 可用 `chips_per_bb` 转成 BB，锦标赛 EV 用奖金单位。逐座向量包含弃牌座位，无定义的行级统计用空 `optional` 表示。
- 可预期的输入、行动路径、模式及预算失败通过 `ErrorCode` 返回。成功结果拥有自己的数据，可在输入释放后继续读取。CLI 和网页适配层可按错误码生成对应的提示。
