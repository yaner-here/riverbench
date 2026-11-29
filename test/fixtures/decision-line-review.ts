import { SAMPLE_POKERSTARS_HAND } from './sample-hand-history.ts'

const betCall = 'Villain: checks\nHero: bets $2\nVillain: calls $2'
const base = (index: number) => SAMPLE_POKERSTARS_HAND.replace('#876543210', `#90876543${index}`).replace('19:01:00', `19:0${index}:00`)

export const DECISION_LINE_HISTORIES = [
  base(1).replace('Villain: checks\nHero: checks', betCall)
    .replace('Villain: bets $3\nHero: calls $3', 'Villain: bets $3\nHero: raises $6 to $9\nVillain: calls $6')
    .replaceAll('$12', '$28'),
  base(2).replaceAll('[As Kd]', '[Qs 8d]').replace('Villain: checks\nHero: checks', betCall)
    .replace('Villain: bets $3\nHero: calls $3', 'Villain: checks\nHero: checks')
    .replace('Hero collected $12', 'Villain collected $10').replace('Total pot $12', 'Total pot $10'),
  base(3).replace('Villain: checks\nHero: checks', betCall).split('Villain: bets $3')[0] + 'Villain: checks\n',
  base(4),
  base(5).replace('Villain: checks\nHero: checks', 'Hero: bets $2\nVillain: calls $2'),
].join('\n\n')
