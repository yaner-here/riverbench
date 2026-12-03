export const CHIP_EPSILON_BB = 1e-6

export function canIncreasePrice(lastActed: number | undefined, price: number, minIncrement: number) {
  return lastActed === undefined || price - lastActed >= minIncrement - CHIP_EPSILON_BB
}

export function canRaiseTo(target: number, cap: number, price: number, minIncrement: number, maxTarget: number) {
  return target > price + CHIP_EPSILON_BB && target <= maxTarget + CHIP_EPSILON_BB &&
    (target >= price + minIncrement - CHIP_EPSILON_BB || Math.abs(target - cap) < CHIP_EPSILON_BB)
}
