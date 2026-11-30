// Copy into the pinned b-inary/postflop-solver checkout as examples/riverbench.rs.
// Emits TSV so the reference importer needs only the Python standard library.
use postflop_solver::*;
use std::{env, fs};

fn sizes(words: &[&str], stack: i32, is_raise: bool) -> Vec<BetSize> {
    words.iter().map(|&word| match (word, is_raise) {
        ("allin", false) => BetSize::AllIn,
        ("allin", true) => BetSize::Additive(stack, 1),
        (_, false) => BetSize::Additive(word.parse().unwrap(), 0),
        _ => panic!("only all-in raises are supported by this exporter"),
    }).collect()
}

fn export(game: &mut PostFlopGame, steps: &mut Vec<usize>, path: &str) {
    if game.is_terminal_node() {
        return;
    }
    if game.is_chance_node() {
        let cards = game.possible_cards();
        for card in 0..52 {
            if cards & (1 << card) == 0 {
                continue;
            }
            game.play(card);
            steps.push(card);
            export(game, steps, &format!("{path}/deal:{}", card_to_string(card as u8).unwrap()));
            steps.pop();
            game.apply_history(steps);
        }
        return;
    }

    let actor = game.current_player();
    let actions = game.available_actions();
    let names: Vec<_> = actions.iter().map(|action| match action {
        Action::Check => "check".to_string(),
        Action::Fold => "fold".to_string(),
        Action::Call => "call".to_string(),
        Action::Bet(n) | Action::Raise(n) | Action::AllIn(n) => format!("raise_to:{n}"),
        _ => panic!("unexpected action"),
    }).collect();
    let hands = holes_to_strings(game.private_cards(actor)).unwrap();
    let board = game.current_board();
    let strategy = game.strategy();
    let combos = hands.len();
    for (i, (hand, &(a, b))) in hands.iter().zip(game.private_cards(actor)).enumerate() {
        if board.contains(&a) || board.contains(&b) {
            continue;
        }
        let values = (0..actions.len()).map(|j| strategy[j * combos + i].to_string()).collect::<Vec<_>>();
        println!("row\t{actor}\t{path}\t{hand}\t{}\t{}", names.join(","), values.join(","));
    }
    for (index, name) in names.iter().enumerate() {
        game.play(index);
        steps.push(index);
        let separator = if path.is_empty() { "" } else { "/" };
        export(game, steps, &format!("{path}{separator}{actor}:{name}"));
        steps.pop();
        game.apply_history(steps);
    }
}

fn main() {
    let mut args = env::args().skip(1);
    let input = fs::read_to_string(args.next().expect("expected .gto file")).unwrap();
    let mut board = Vec::new();
    let mut stacks = Vec::<i32>::new();
    let mut stakes = Vec::<i32>::new();
    let mut cards = [Vec::new(), Vec::new()];
    let mut weights = [Vec::<f32>::new(), Vec::<f32>::new()];
    let mut streets = [BetSizeOptions::default(), BetSizeOptions::default(), BetSizeOptions::default()];
    let mut positional_bets = [[None, None], [None, None], [None, None]];
    for line in input.lines() {
        let tokens: Vec<_> = line.split_whitespace().collect();
        match tokens.as_slice() {
            ["board", _, rest @ ..] => board.extend_from_slice(rest),
            ["seat", stack, paid, "0", "0", "0", "-1", _] => {
                stacks.push(stack.parse().unwrap());
                stakes.push(paid.parse().unwrap());
            }
            ["hand", weight, a, b] => {
                let seat = stacks.len() - 1;
                cards[seat].push((card_from_str(a).unwrap(), card_from_str(b).unwrap()));
                weights[seat].push(weight.parse().unwrap());
            }
            ["bets", street, rest @ ..] => {
                streets[street.parse::<usize>().unwrap() - 1].bet = sizes(rest, stacks[0], false);
            }
            [side @ ("oop_bets" | "ip_bets"), street, rest @ ..] => {
                let player = usize::from(*side == "ip_bets");
                positional_bets[street.parse::<usize>().unwrap() - 1][player] =
                    Some(sizes(rest, stacks[0], false));
            }
            ["sizes", street, rest @ ..] => {
                streets[street.parse::<usize>().unwrap() - 1].raise = sizes(rest, stacks[0], true);
            }
            _ => {}
        }
    }
    assert_eq!(stacks.len(), 2);
    assert_eq!(stacks[0], stacks[1]);
    assert_eq!(stakes[0], stakes[1]);
    let range = std::array::from_fn(|seat| {
        let max_weight = weights[seat].iter().copied().fold(0.0, f32::max);
        let scaled: Vec<_> = weights[seat].iter().map(|weight| weight / max_weight).collect();
        Range::from_hands_weights(&cards[seat], &scaled).unwrap()
    });
    let card_config = CardConfig {
        range,
        flop: flop_from_str(&board[..3].join("")).unwrap(),
        turn: board.get(3).map_or(NOT_DEALT, |card| card_from_str(card).unwrap()),
        river: board.get(4).map_or(NOT_DEALT, |card| card_from_str(card).unwrap()),
    };
    let bet_sizes = |street: usize| std::array::from_fn(|player| {
        let mut menu = streets[street].clone();
        if let Some(bets) = &positional_bets[street][player] {
            menu.bet = bets.clone();
        }
        menu
    });
    let tree = ActionTree::new(TreeConfig {
        initial_state: match board.len() {
            3 => BoardState::Flop,
            4 => BoardState::Turn,
            5 => BoardState::River,
            _ => panic!("expected three to five board cards"),
        },
        starting_pot: stakes.iter().sum(),
        effective_stack: stacks[0],
        flop_bet_sizes: bet_sizes(0),
        turn_bet_sizes: bet_sizes(1),
        river_bet_sizes: bet_sizes(2),
        ..Default::default()
    }).unwrap();
    let mut game = PostFlopGame::with_config(card_config, tree).unwrap();
    game.allocate_memory(false);
    let iterations = 6000;
    let exploitability = solve(&mut game, iterations, -1.0, false);
    let ev = compute_current_ev(&game);
    println!("meta\t{iterations}\t{}\t{}\t{}", 2.0 * exploitability, ev[0], ev[1]);
    export(&mut game, &mut Vec::new(), "");
}
