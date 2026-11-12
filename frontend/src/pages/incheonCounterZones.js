// Letter centers on the official 1480 × 470 departure-floor images.
const zonePositions = {
  T1: {
    A: [1210, 440], B: [1155, 396], C: [1087, 356], D: [1014, 320],
    E: [937, 296], F: [858, 281], G: [791, 273], H: [618, 276],
    J: [537, 296], K: [459, 324], L: [389, 361], M: [321, 405], N: [269, 440],
  },
  T2: {
    A: [1149, 330], B: [1083, 311], C: [1007, 294], D: [931, 283],
    E: [853, 273], F: [789, 271], G: [689, 271], H: [620, 274],
    J: [544, 281], K: [466, 293], L: [393, 310], M: [329, 331], N: [286, 348],
  },
}

export function incheonCounterZones(terminal, assignment) {
  const positions = zonePositions[terminal]
  if (!positions) return []
  const codes = String(assignment ?? '').normalize('NFKC').trim().toUpperCase()
  if (!/^[A-Z]\d*(?:[\s,/;~–—-]+[A-Z]\d*)*$/.test(codes)) return []

  const zones = Object.keys(positions)
  const selected = new Set(codes.match(/[A-Z]/g))
  for (const [, start, end] of codes.matchAll(/([A-Z])\s*[-~–—]\s*([A-Z])(?!\d)/g)) {
    const first = zones.indexOf(start)
    const last = zones.indexOf(end)
    if (first >= 0 && last >= first) {
      zones.slice(first, last + 1).forEach((zone) => selected.add(zone))
    }
  }

  return zones.filter((zone) => selected.has(zone)).map((zone) => {
    const [x, y] = positions[zone]
    return { zone, left: `${x / 1480 * 100}%`, top: `${y / 470 * 100}%` }
  })
}
