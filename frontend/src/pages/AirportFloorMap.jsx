import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Panel from '../components/Panel.jsx'

const quickSearch = ['환전', '약국', '화장실']

function compactName(name) {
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

function gateNumber(value) {
  const number = compactName(String(value ?? '')).replace(/^(?:탑승구|탑승게이트|boardinggate|gate)/, '')
    .replace(/(?:번)?(?:탑승구|탑승게이트|boardinggate|gate)$/, '').replace(/번$/, '')
  return /^\d+[a-z]?$/.test(number) ? number.replace(/^0+(?=\d)/, '') : ''
}

function relevantPins(pins, facility, airline, gate, departureEntrances) {
  if (facility === 'check-in') return pins.filter((pin) => isAirlineCounter(pin, airline))
  if (facility === 'gate') return pins.filter((pin) => gateNumber(pin.name) === gate)
  if (departureEntrances) return pins.filter(({ name }) => name === '출발장 입구')
  const label = /^(?:국내선|국제선)?(?:보안검색(?:장|대)?|securitycheck(?:point)?)(?:\d+)?$/
  return pins.filter((pin) => label.test(compactName(pin.name)))
}

export default function AirportFloorMap({ airport, flight, facility }) {
  const [line, setLine] = useState(flight.flight_type || '')
  const [floorId, setFloorId] = useState(null)
  const [data, setData] = useState(null)
  const [floorMatches, setFloorMatches] = useState(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [imageFailed, setImageFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [activePin, setActivePin] = useState(null)
  const [zoomed, setZoomed] = useState(false)
  const viewport = useRef(null)
  const diagram = useRef(null)
  const code = flight.departure_airport
  const checkIn = facility === 'check-in'
  const security = facility === 'security'
  const gateMap = facility === 'gate'
  const gate = gateNumber(flight.gate)
  const focused = facility !== 'facilities'
  const airline = compactName(flight.airline || '')
  const requestedFloor = focused ? null : floorId
  // 김포 국내선 공식 이용 안내는 2층을 탑승수속층으로 지정한다.
  const checkInFloor = checkIn && code === 'GMP' && line === 'domestic' ? '2F' : null
  const departureEntrances = security && code === 'GMP' && line === 'domestic'
  const knownFloor = departureEntrances ? '3F' : checkInFloor

  useEffect(() => {
    if (!line || (gateMap && !gate)) return
    const controller = new AbortController()

    async function loadFloor(id) {
      const params = new URLSearchParams({ flight_type: line })
      if (gateMap) params.set('gate_labels', 'true')
      if (departureEntrances) params.set('departure_entrances', 'true')
      if (id !== null) params.set('floor_id', id)
      const response = await fetch(`/api/airports/${encodeURIComponent(code)}/facility-map?${params}`, { signal: controller.signal })
      if (!response.ok) throw new Error('Airport floor map unavailable')
      return response.json()
    }

    async function load() {
      try {
        const initial = await loadFloor(requestedFloor)
        if (controller.signal.aborted) return
        if (!focused) {
          setData(initial)
          return
        }

        const floors = knownFloor ? initial.floors.filter(({ name }) => name === knownFloor) : initial.floors
        const results = await Promise.allSettled(floors.map(({ id }) =>
          id === initial.floor_id ? initial : loadFloor(id)))
        if (controller.signal.aborted) return
        const maps = results.flatMap((result) => {
          if (result.status !== 'fulfilled') return []
          const map = result.value
          const pins = relevantPins(map.pins, facility, airline, gate, departureEntrances)
          return pins.length ? [{ ...map, pins }] : []
        })
        setFloorMatches({ maps, incomplete: results.some(({ status }) => status === 'rejected') })
      } catch {
        if (!controller.signal.aborted) setError(true)
      }
    }

    load()
    return () => controller.abort()
  }, [code, line, requestedFloor, attempt, focused, facility, airline, knownFloor, gateMap, gate, departureEntrances])

  const maps = floorMatches?.maps
  const currentMap = focused ? maps?.find(({ floor_id }) => floor_id === floorId) ?? maps?.[0] : data
  const floorOptions = focused
    ? maps?.map((map) => map.floors.find(({ id }) => id === map.floor_id)) ?? []
    : data?.floors ?? []
  const loading = Boolean(line && !error && (!gateMap || gate) && (focused ? !floorMatches : !data || (floorId !== null && floorId !== data.floor_id)))
  const floor = currentMap?.floors.find(({ id }) => id === currentMap.floor_id)
  const search = query.trim().toLowerCase().replaceAll(' ', '')
  const highlightLocation = focused || Boolean(search || activePin)
  const pins = currentMap?.pins.filter(({ name }) => focused || name.toLowerCase().replaceAll(' ', '').includes(search)) || []
  const locationLabel = checkIn ? '체크인 카운터' : facility === 'security' ? '보안검색장' : '탑승구'
  const mapLabel = gateMap ? `${gate.toUpperCase()}번 탑승구` : departureEntrances ? '보안검색으로 가는 출발장 입구' : locationLabel
  const selectedPin = pins.find(({ id }) => id === activePin)
  const locationPin = highlightLocation ? selectedPin ?? pins[0] : null
  const multipleCheckpoints = security && pins.length > 1

  useLayoutEffect(() => {
    if (!zoomed || !locationPin || !viewport.current || !diagram.current) return
    const frame = viewport.current
    const plan = diagram.current
    frame.scrollTo({
      left: plan.clientWidth * (locationPin.left + locationPin.width / 2) / 100 - frame.clientWidth / 2,
      top: plan.clientHeight * locationPin.top / 100 - frame.clientHeight / 2,
    })
  }, [zoomed, locationPin])

  function chooseFloor(id) {
    if (id === (floorId ?? currentMap?.floor_id)) return
    setFloorId(id)
    setActivePin(null)
    setZoomed(false)
    setError(false)
    setImageFailed(false)
  }

  function searchFacilities(value) {
    setQuery(value)
    setActivePin(null)
    setZoomed(false)
  }

  return (
    <Panel title={`${airport.name} 층별 지도`}>
      {!flight.flight_type && (
        <label className="airport-map-field">
          이용 구역
          <select value={line} onChange={(event) => {
            setLine(event.target.value)
            setFloorId(null)
            setData(null)
            setFloorMatches(null)
            setError(false)
            setImageFailed(false)
            setActivePin(null)
            setZoomed(false)
          }}>
            <option value="">국내선 또는 국제선 선택</option>
            <option value="domestic">국내선</option>
            <option value="international">국제선</option>
          </select>
        </label>
      )}
      {floorOptions.length > 1 && (
        <div className="actions airport-floor-buttons" role="group" aria-label="공항 층 선택">
          {floorOptions.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              className={id === (floorId ?? currentMap?.floor_id) ? 'button' : 'button secondary'}
              aria-pressed={id === (floorId ?? currentMap?.floor_id)}
              onClick={() => chooseFloor(id)}
            >{name}</button>
          ))}
        </div>
      )}
      {loading && <p role="status" className="muted">공식 층별 지도를 불러오는 중이에요.</p>}
      {gateMap && !gate && <p role="status" className="muted">배정된 탑승구 번호가 확인되면 지도에 표시돼요.</p>}
      {error && <p role="status" className="muted">층별 지도를 불러오지 못했어요. 아래 공식 지도에서 확인하세요.</p>}
      {floorMatches?.incomplete && <p role="status" className="muted">일부 층의 정보를 불러오지 못했어요. 전체 위치는 아래 공식 지도에서 확인하세요.</p>}
      {!loading && !error && floorMatches && !currentMap && (
        <p role="status" className="muted">공식 지도 데이터에서 {checkIn ? '해당 항공사의 ' : ''}{mapLabel} 위치를 확인하지 못했어요.</p>
      )}
      {!loading && !error && currentMap && (
        <>
          {focused ? (
            <div className="airport-counter-toolbar">
              <p className="airport-counter-caption">{checkIn && `${flight.airline || flight.flight_number} · `}{floor.name} {mapLabel}</p>
              {highlightLocation && !imageFailed && (
                <button type="button" className="button secondary" onClick={() => setZoomed(!zoomed)}>
                  {zoomed ? '전체 지도 보기' : `${checkIn ? '카운터' : locationLabel} 위치 확대`}
                </button>
              )}
            </div>
          ) : (
            <>
              <label className="airport-map-field">
                {floor.name} 시설 검색
                <input type="search" value={query} onChange={(event) => searchFacilities(event.target.value)} />
              </label>
              <div className="actions airport-floor-buttons" aria-label="자주 찾는 시설" role="group">
                {quickSearch.map((name) => (
                  <button className="button secondary" key={name} type="button" onClick={() => searchFacilities(name)}>{name}</button>
                ))}
              </div>
            </>
          )}
          {multipleCheckpoints && !imageFailed && (
            <div className="airport-security-map-options" role="group" aria-label="보안검색장 지도 위치">
              {pins.map((pin, index) => (
                <button key={pin.id} type="button"
                  className={pin.id === locationPin?.id ? 'button' : 'button secondary'}
                  aria-pressed={pin.id === locationPin?.id}
                  onClick={() => { setActivePin(pin.id); setZoomed(true) }}
                >지도 표시 {index + 1}</button>
              ))}
            </div>
          )}
          {!focused && search && pins.length > 0 && (
            <ul className="airport-map-results airport-security-map-options">
              {pins.map((pin) => (
                <li key={pin.id}>
                  <button type="button" aria-pressed={pin.id === locationPin?.id}
                    onClick={() => { setActivePin(pin.id); setZoomed(!imageFailed) }}>{pin.name}</button>
                </li>
              ))}
            </ul>
          )}
          {!focused && zoomed && (
            <button type="button" className="button secondary" onClick={() => setZoomed(false)}>전체 지도 보기</button>
          )}
          {imageFailed ? (
            <p role="status" className="muted">층별 지도 이미지를 불러오지 못했어요.</p>
          ) : (
            <div className={zoomed ? 'airport-map-viewport is-zoomed' : 'airport-map-viewport'} ref={viewport}
              tabIndex={zoomed ? 0 : undefined} aria-label={zoomed ? `확대된 ${locationLabel} 지도` : undefined}>
            <div className="airport-floor-diagram" ref={diagram}>
              <img src={currentMap.image} alt={`${airport.name} ${floor.name} 공식 안내도`} onError={() => setImageFailed(true)} />
              {pins.map((pin, index) => {
                const marked = focused || search || pin.id === activePin
                return (
                <button
                  type="button"
                  className={gateMap || departureEntrances ? 'airport-map-pin airport-map-counter airport-numbered-gate'
                    : marked ? 'airport-map-pin airport-map-counter' : 'airport-map-pin'}
                  key={pin.id}
                  aria-label={multipleCheckpoints ? `${pin.name} 지도 표시 ${index + 1}` : pin.name}
                  title={pin.name}
                  aria-pressed={pin.id === (locationPin?.id ?? activePin)}
                  onClick={() => setActivePin(pin.id)}
                  style={{
                    left: `${pin.left + (marked ? pin.width / 2 : 0)}%`,
                    top: `${pin.top}%`,
                    width: marked ? undefined : `${pin.width}%`,
                  }}
                >
                  {marked ? (
                    <>
                      <span className="airport-map-counter-dot" aria-hidden="true">{multipleCheckpoints ? index + 1 : '✓'}</span>
                      {locationPin?.id === pin.id && (
                        <span className={pin.left > 50 ? 'airport-map-counter-name is-left' : 'airport-map-counter-name'} aria-hidden="true">
                          {checkIn ? flight.airline || pin.name : pin.name}
                        </span>
                      )}
                    </>
                  ) : <img src={pin.icon} alt="" />}
                </button>
                )
              })}
            </div>
            </div>
          )}
          <p role="status" className="muted">
            {selectedPin ? `${floor.name} · ${selectedPin.name}`
              : highlightLocation && locationPin ? `파란색 표시가 ${focused ? mapLabel : locationPin.name} 위치예요.`
                : pins.length ? '지도 표시를 누르면 시설 이름을 확인할 수 있어요.'
                : '이 층에 검색 결과가 없어요. 다른 층이나 검색어로 확인해 보세요.'}
          </p>
        </>
      )}
      <div className="actions">
        {(error || floorMatches?.incomplete) && (
          <button className="button" type="button" onClick={() => {
            setError(false)
            setFloorMatches(null)
            setActivePin(null)
            setZoomed(false)
            setImageFailed(false)
            setAttempt((value) => value + 1)
          }}>다시 불러오기</button>
        )}
        <a className="button secondary" href={airport.map} target="_blank" rel="noreferrer">
          공식 지도 새 탭에서 열기 <span aria-hidden="true">↗</span>
        </a>
      </div>
    </Panel>
  )
}
