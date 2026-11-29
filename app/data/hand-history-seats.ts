export function readHandSeats(header: string, actionPlayers: ReadonlySet<string>) {
  const seats = [...header.matchAll(
    /^Seat\s+(\d+):\s+(.+?)\s+\([\$€£]?([\d,.]+)(?:\s+in chips)?(?:,\s*[\$€£]?[\d,.]+\s+bounty)?\)(\s+is sitting out)?\s*$/gim,
  )].map((match) => ({
    seatNum: Number(match[1]),
    name: match[2].trim(),
    chips: Number(match[3].replace(/,/g, '')),
    sittingOut: Boolean(match[4]),
  })).sort((a, b) => a.seatNum - b.seatNum)
  const active = seats.filter((seat) => !seat.sittingOut || actionPlayers.has(seat.name))
  return active.length >= 2 ? active : seats
}
