export function compactName(name) {
  return name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

function isAirlineCounter(pin, airline) {
  if (!airline) return false
  const name = compactName(pin.name)
  const carrier = name
    .replace(/^(?:항공사카운터|체크인카운터|탑승수속카운터|체크인|탑승수속)/, '')
    .replace(/(?:항공사카운터|체크인카운터|탑승수속카운터|카운터|체크인|탑승수속)$/, '')
  return carrier === airline
    || (['티웨이항공', '트리니티항공'].includes(airline) && ['티웨이항공', '트리니티항공'].includes(carrier))
}

export function gateNumber(value) {
  const number = compactName(String(value ?? '')).replace(/^(?:탑승구|탑승게이트|boardinggate|gate)/, '')
    .replace(/(?:번)?(?:탑승구|탑승게이트|boardinggate|gate)$/, '').replace(/번$/, '')
  return /^(?:r\d{1,2}|\d+[a-z]?)$/.test(number) ? number.replace(/^0+(?=\d)/, '') : ''
}

export function relevantPins(pins, facility, airline, gate, departureEntrances) {
  if (facility === 'check-in') return pins.filter((pin) => isAirlineCounter(pin, airline))
  if (facility === 'gate') return pins.filter((pin) => gateNumber(pin.name) === gate)
  if (departureEntrances) return pins.filter(({ name }) => name === '출발장 입구')
  const label = /^(?:국내선|국제선)?(?:보안검색(?:장|대)?|securitycheck(?:point)?)(?:\d+)?$/
  return pins.filter((pin) => label.test(compactName(pin.name)))
}

export async function fetchFloorMap({ code, line, gateMap, departureEntrances, floorId, signal }) {
  const params = new URLSearchParams({ flight_type: line })
  if (gateMap) params.set('gate_labels', 'true')
  if (departureEntrances) params.set('departure_entrances', 'true')
  if (floorId !== null) params.set('floor_id', floorId)

  const response = await fetch(`/api/airports/${encodeURIComponent(code)}/facility-map?${params}`, { signal })
  if (!response.ok) throw new Error('Airport floor map unavailable')
  return response.json()
}

export async function findMapsWithPins(initial, loadFloor, knownFloor, filterPins, showKnownFloor = false) {
  const floors = knownFloor ? initial.floors.filter(({ name }) => name === knownFloor) : initial.floors
  const results = await Promise.allSettled(floors.map(({ id }) =>
    id === initial.floor_id ? initial : loadFloor(id),
  ))
  const maps = results.flatMap((result) => {
    if (result.status !== 'fulfilled') return []
    const map = result.value
    const pins = filterPins(map.pins)
    // A verified check-in floor is still useful when the official map has no airline marker.
    return pins.length || (showKnownFloor && knownFloor) ? [{ ...map, pins }] : []
  })
  return { maps, incomplete: results.some(({ status }) => status === 'rejected') }
}
