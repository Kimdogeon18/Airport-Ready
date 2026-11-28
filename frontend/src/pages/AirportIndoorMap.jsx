import { useEffect, useState } from 'react'
import Panel from '../components/Panel.jsx'
import { incheonLocationMap } from './airportDirectory.js'

export default function AirportIndoorMap({ airport, facility, flight }) {
  const [copyMessage, setCopyMessage] = useState('')
  const [mapAttempt, setMapAttempt] = useState(0)
  const [loadedMap, setLoadedMap] = useState(null)
  const [slowMap, setSlowMap] = useState(null)
  const [selectedFacility, setSelectedFacility] = useState(null)
  const [gatePoi, setGatePoi] = useState(undefined)
  const facilities = facility === 'facilities'
  const places = facilities && airport.places
  const gate = String(flight.gate ?? '').trim()
  const hasGate = !facilities && /^\d{1,3}[a-z]?$/i.test(gate)
  const locationId = facilities ? selectedFacility?.id : gatePoi
  const mapUrl = locationId ? incheonLocationMap(locationId)
    : facilities ? airport.indoorMap : airport.boardingMap
  const documentLoaded = loadedMap === mapUrl

  useEffect(() => {
    if (!hasGate) return
    const controller = new AbortController()
    fetch(`/api/airports/ICN/gate-location?gate=${encodeURIComponent(gate)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((result) => {
        if (!controller.signal.aborted) setGatePoi(result?.poi_id ?? null)
      })
      .catch(() => {
        if (!controller.signal.aborted) setGatePoi(null)
      })
    return () => controller.abort()
  }, [gate, hasGate])

  useEffect(() => {
    if (!mapUrl || documentLoaded) return
    const timer = window.setTimeout(() => setSlowMap(mapUrl), 8000)
    return () => window.clearTimeout(timer)
  }, [documentLoaded, mapAttempt, mapUrl])

  return (
    <Panel title={facilities ? '인천공항 편의시설 지도' : '인천공항 탑승구 지도'}>
      {!facilities && airport.boardingLocation && (
        <div className="airport-check-in-summary">
          <div>
            <p className="muted">탑승 위치</p>
            <p className="airport-check-in-location">{airport.boardingLocation}{gate && ` · ${gate}번 탑승구`}</p>
          </div>
        </div>
      )}
      {places && (
        <div className="airport-exchange">
          <h3>주요 편의시설</h3>
          <ul>
            {places.map((place) => (
              <li key={place.id}>
                <strong>{place.name}</strong><p className="muted">{place.location}</p>
                <button type="button" className="button secondary"
                  aria-label={`${place.name} 지도에 표시`} aria-pressed={selectedFacility?.id === place.id}
                  onClick={() => setSelectedFacility(place)}>지도에 표시</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="muted">
        {facilities
          ? selectedFacility ? `지도 표시 · ${selectedFacility.name}` : '시설 목록에서 지도에 표시를 누르거나, 공식 지도에서 시설을 검색하세요.'
          : gatePoi ? `지도 표시 · ${gate}번 탑승구`
            : hasGate && gatePoi === undefined ? `${gate}번 탑승구 위치를 확인하고 있어요.`
              : gate ? `${gate}번 탑승구는 공식 탑승구 안내에서 확인하세요.`
            : '탑승구가 배정되면 공식 지도에서 번호를 검색할 수 있어요.'}
      </p>
      {!facilities && /^\d+[a-z]?$/i.test(gate) && (
        <div className="actions">
          <button type="button" className="button secondary" onClick={async () => {
            try {
              await navigator.clipboard.writeText(gate)
              setCopyMessage('탑승구 번호를 복사했어요.')
            } catch {
              setCopyMessage(`지도 검색창에 ${gate}을(를) 입력하세요.`)
            }
          }}>탑승구 번호 복사</button>
          <span role="status" className="muted">{copyMessage}</span>
        </div>
      )}
      <div className="actions">
        {selectedFacility && <button type="button" className="button secondary" onClick={() => setSelectedFacility(null)}>전체 지도 보기</button>}
        {mapUrl && (
          <>
            <a className="button secondary" href={mapUrl} target="_blank" rel="noreferrer">
              공식 지도 새 탭에서 열기 <span aria-hidden="true">↗</span>
            </a>
            <button type="button" className="button secondary" onClick={() => {
              setLoadedMap(null)
              setSlowMap(null)
              setMapAttempt((attempt) => attempt + 1)
            }}>지도 다시 불러오기</button>
          </>
        )}
        <a className="button secondary" href={airport[facility]} target="_blank" rel="noreferrer">
          {facilities ? '시설 운영시간 보기' : '공식 탑승구 안내'} <span aria-hidden="true">↗</span>
        </a>
      </div>
      {mapUrl && (
        <>
          <p className="muted" role="status">
            {documentLoaded ? '지도 영역이 비어 있으면 위의 새 탭 열기 또는 다시 불러오기를 이용하세요.'
              : slowMap === mapUrl ? '공식 지도 연결이 지연되고 있어요. 위에서 새 탭으로 열 수 있어요.'
                : '공식 지도를 불러오는 중이에요.'}
          </p>
          <iframe
            key={`${mapUrl}-${mapAttempt}`}
            className="airport-indoor-map"
            src={mapUrl}
            title={facilities ? '인천공항 공식 편의시설 검색 지도' : '인천공항 공식 탑승구 검색 지도'}
            onLoad={() => setLoadedMap(mapUrl)}
            allowFullScreen
          />
        </>
      )}
      {facilities && airport.floorPlan && (
        <details className="airport-map-fallback">
          <summary>3층 출국장·체크인 구역 안내도</summary>
          <a className="airport-floor-plan" href={airport.map} target="_blank" rel="noreferrer">
            <img src={airport.floorPlan} loading="lazy" alt={`${airport.location} 3층 출국장·체크인 구역 배치도`} />
          </a>
        </details>
      )}
    </Panel>
  )
}
