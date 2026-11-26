import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Panel from '../components/Panel.jsx'
import { counterAirline } from './airportDirectory.js'
import { compactName, fetchFloorMap, findMapsWithPins, gateNumber, relevantPins } from '../airport/floorMaps.js'

const quickSearch = ['환전', '약국', '화장실']

export default function AirportFloorMap({ airport, flight, facility }) {
  const [line, setLine] = useState(airport.flightType || '')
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
  const carrier = counterAirline(flight) || ''
  const airline = compactName(carrier)
  const requestedFloor = focused ? null : floorId
  // 김포 국내선 공식 이용 안내는 2층을 탑승수속층으로 지정한다.
  const checkInFloor = checkIn && (airport.checkInFloor || (code === 'GMP' && line === 'domestic' ? '2F' : null))
  const departureEntrances = security && code === 'GMP' && line === 'domestic'
  const knownFloor = departureEntrances ? '3F' : checkInFloor

  useEffect(() => {
    if (!line || (gateMap && !gate)) return
    const controller = new AbortController()

    const loadFloor = (floorId) => fetchFloorMap({
      code, line, gateMap, departureEntrances, floorId, signal: controller.signal,
    })

    async function load() {
      try {
        const initial = await loadFloor(requestedFloor)
        if (controller.signal.aborted) return
        if (!focused) {
          setData(initial)
          return
        }

        const results = await findMapsWithPins(initial, loadFloor, knownFloor, (pins) =>
          relevantPins(pins, facility, airline, gate, departureEntrances),
          checkIn,
        )
        if (!controller.signal.aborted) setFloorMatches(results)
      } catch {
        if (!controller.signal.aborted) setError(true)
      }
    }

    load()
    return () => controller.abort()
  }, [code, line, requestedFloor, attempt, focused, facility, airline, knownFloor, gateMap, gate, departureEntrances, airport.checkInFloor, checkIn])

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
    if (!zoomed || !viewport.current || !diagram.current) return
    const frame = viewport.current
    const plan = diagram.current
    const horizontalCenter = locationPin ? (locationPin.left + locationPin.width / 2) / 100 : 0.5
    frame.scrollTo({
      left: plan.clientWidth * horizontalCenter - frame.clientWidth / 2,
      top: locationPin ? plan.clientHeight * locationPin.top / 100 - frame.clientHeight / 2 : 0,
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
      {!airport.flightType && (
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
              <p className="airport-counter-caption">
                {checkIn && !pins.length ? airport.checkInLocation || airport.location : <>{checkIn && `${carrier || flight.flight_number} · `}{floor.name} {mapLabel}</>}
              </p>
              {highlightLocation && !imageFailed && (
                <button type="button" className="button secondary" onClick={() => setZoomed(!zoomed)}>
                  {zoomed ? '전체 지도 보기' : checkIn && !pins.length ? '수속층 지도 확대' : `${checkIn ? '카운터' : locationLabel} 위치 확대`}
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
          {!focused && !imageFailed && (
            <button
              type="button"
              className={'button secondary airport-map-zoom-control' + (zoomed ? '' : ' is-overview')}
              onClick={() => setZoomed(!zoomed)}
            >
              {zoomed ? '전체 지도 보기' : '층별 지도 확대'}
            </button>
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
                          {checkIn ? carrier || pin.name : pin.name}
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
                : checkIn ? '공식 안내에 따른 수속층 지도예요. 항공사 카운터의 정확한 위치는 현장 안내판에서 확인하세요.'
                  : '이 층에 검색 결과가 없어요. 다른 층이나 검색어로 확인해 보세요.'}
          </p>
          {checkIn && pins.length > 0 && <p className="muted">공식 지도에 표시된 항공사 구역이며, 해당 항공편의 실시간 배정 카운터를 뜻하지는 않아요.</p>}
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
