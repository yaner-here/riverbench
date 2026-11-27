import { Database } from 'bun:sqlite'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { atomicJSON } from './batch.ts'
import { parseSpot, parseSpotKey } from './batch-validation.ts'

const scopes = {
  all: '1 = 1',
  preflop: "lower(street) = 'preflop'",
  'flop-roots': "lower(street) = 'flop' AND history_spot = 0 AND flop_actions = '' AND turn_actions = '' AND river_actions = ''",
  turn: "lower(street) = 'turn'",
  river: "lower(street) = 'river'",
}

type Row = {
  spotKey: string
  profile: string
  depth: string
  actorPos: string
  street: string
  board: string
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
}

async function main() {
  const { values } = parseArgs({ options: {
    db: { type: 'string' }, output: { type: 'string' }, scope: { type: 'string', default: 'all' }, help: { type: 'boolean' },
  } })
  if (values.help) {
    console.log('Usage: bun native/gto/tools/export-catalog.ts --db FILE --output FILE [--scope all|preflop|flop-roots|turn|river]')
    return
  }
  if (!values.db || !values.output || !Object.hasOwn(scopes, values.scope)) throw new Error('Specify --db FILE, --output FILE and a known --scope')
  const input = resolve(values.db)
  const output = resolve(values.output)
  if ((process.platform === 'win32' ? input.toLowerCase() === output.toLowerCase() : input === output)) {
    throw new Error('Catalog output must differ from the input database')
  }
  const scope = values.scope as keyof typeof scopes
  const database = new Database(input, { readonly: true })
  try {
    const records = database.query<Row, []>(`SELECT spot_key AS spotKey, gametype AS profile, depth,
      actor_pos AS actorPos, street, board, preflop_actions AS preflopActions,
      flop_actions AS flopActions, turn_actions AS turnActions, river_actions AS riverActions,
      history_spot AS historySpot FROM gto_nodes WHERE ${scopes[scope]} ORDER BY spot_key`).all()
    const spots = records.map((record) => {
      const spot = parseSpot({ ...record, depth: Number(record.depth) })
      const key = parseSpotKey(spot.spotKey)
      if (key.board !== record.board || key.preflopActions !== record.preflopActions ||
        key.flopActions !== record.flopActions || key.turnActions !== record.turnActions ||
        key.riverActions !== record.riverActions || key.historySpot !== record.historySpot) {
        throw new Error(`Catalog key does not match stored lookup columns: ${spot.spotKey}`)
      }
      const street = ['preflop', '', '', 'flop', 'turn', 'river'][key.cards.length]
      if (street !== record.street.toLowerCase()) throw new Error(`Catalog street differs from its board: ${spot.spotKey}`)
      return { ...spot, street, board: key.board, preflopActions: key.preflopActions, flopActions: key.flopActions,
        turnActions: key.turnActions, riverActions: key.riverActions, historySpot: key.historySpot }
    })
    await atomicJSON(output, { schema: 'river-gto-catalog/v1', spots })
    console.log(`Exported ${spots.length} exact ${scope} keys`)
  } finally {
    database.close()
  }
}

try {
  await main()
} catch (error) {
  console.error(`river-gto catalog: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 2
}
