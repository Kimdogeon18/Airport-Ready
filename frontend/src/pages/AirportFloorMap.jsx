import { useEffect, useState } from 'react'
import Panel from '../components/Panel.jsx'

const quickSearch = {
  'check-in': ['체크인', '안내'],
  security: ['보안검색', '화장실'],
  gate: ['탑승구', '화장실'],
  facilities: ['환전', '약국', '화장실'],
}

export default function AirportFloorMap({ airport, flight, facility }) {
  const [line, setLine] = useState(flight.flight_type || '')
  const [floorId, setFloorId] = useState(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [imageFailed, setImageFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [activePin, setActivePin] = useState(null)
  const code = flight.departure_airport

  useEffect(() => {
    if (!line) return
    const controller = new AbortController()
    const params = new URLSearchParams({ flight_type: line })
    if (floorId !== null) params.set('floor_id', floorId)
    fetch(`/api/airports/${encodeURIComponent(code)}/facility-map?${params}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Airport floor map unavailable')
        return response.json()
      })
      .then((result) => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [code, line, floorId, attempt])

  const loading = Boolean(line && !error && (!data || (floorId !== null && floorId !== data.floor_id)))
  const floor = data?.floors.find(({ id }) => id === data.floor_id)
  const search = query.trim().toLowerCase().replaceAll(' ', '')
  const pins = data?.pins.filter(({ name }) => name.toLowerCase().replaceAll(' ', '').includes(search)) || []
  const selectedPin = pins.find(({ id }) => id === activePin)

  function chooseFloor(id) {
    if (id === (floorId ?? data?.floor_id)) return
    setFloorId(id)
    setActivePin(null)
    setError(false)
    setImageFailed(false)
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
            setError(false)
            setImageFailed(false)
            setActivePin(null)
          }}>
            <option value="">국내선 또는 국제선 선택</option>
            <option value="domestic">국내선</option>
            <option value="international">국제선</option>
          </select>
        </label>
      )}
      {data && (
        <div className="actions airport-floor-buttons" role="group" aria-label="공항 층 선택">
          {data.floors.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              className={id === (floorId ?? data.floor_id) ? 'button' : 'button secondary'}
              aria-pressed={id === (floorId ?? data.floor_id)}
              onClick={() => chooseFloor(id)}
            >{name}</button>
          ))}
        </div>
      )}
      {loading && <p role="status" className="muted">공식 층별 지도를 불러오는 중이에요.</p>}
      {error && <p role="status" className="muted">층별 지도를 불러오지 못했어요. 아래 공식 지도에서 확인하세요.</p>}
      {!loading && !error && data && (
        <>
          <label className="airport-map-field">
            {floor.name} 시설 검색
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="actions airport-floor-buttons" aria-label="자주 찾는 시설" role="group">
            {quickSearch[facility].map((name) => (
              <button className="button secondary" key={name} type="button" onClick={() => setQuery(name)}>{name}</button>
            ))}
          </div>
          {imageFailed ? (
            <p role="status" className="muted">층별 지도 이미지를 불러오지 못했어요.</p>
          ) : (
            <div className="airport-floor-diagram">
              <img src={data.image} alt={`${airport.name} ${floor.name} 공식 안내도`} onError={() => setImageFailed(true)} />
              {pins.map((pin) => (
                <button
                  type="button"
                  className="airport-map-pin"
                  key={pin.id}
                  aria-label={pin.name}
                  title={pin.name}
                  aria-pressed={pin.id === activePin}
                  onClick={() => setActivePin(pin.id)}
                  style={{ left: `${pin.left}%`, top: `${pin.top}%`, width: `${pin.width}%` }}
                ><img src={pin.icon} alt="" /></button>
              ))}
            </div>
          )}
          <p role="status" className="muted">
            {selectedPin ? `${floor.name} · ${selectedPin.name}`
              : pins.length ? '지도 표시를 누르면 시설 이름을 확인할 수 있어요.'
                : '이 층에 검색 결과가 없어요. 다른 층이나 검색어로 확인해 보세요.'}
          </p>
          {search && pins.length > 0 && (
            <ul className="airport-map-results">
              {pins.map((pin) => (
                <li key={pin.id}>
                  <button type="button" aria-pressed={pin.id === activePin} onClick={() => setActivePin(pin.id)}>{pin.name}</button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="actions">
        {error && (
          <button className="button" type="button" onClick={() => {
            setError(false)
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
