import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import Panel from '../components/Panel.jsx'
import { fetchFlights, flightNumberKey } from '../flightApi.js'
import PublishedSeatMap from '../seats/PublishedSeatMap.jsx'
import SeatRecommendation from '../seats/SeatRecommendation.jsx'
import { layoutsForFlight, loadSeatLayout, loadSeatLayouts, seatLayoutNotice, seatLayoutPreview } from '../seats/seatLayouts.js'
import { hasSeatTrait } from '../../../viewer/seatTraits.js'
import './SeatGuide.css'

const bookingLinks = {
  KE: 'https://www.koreanair.com/reservation/list',
  TW: 'https://www.trinityairways.com/app/main',
  YP: 'https://www.airpremia.com/a/ko/booking/my-trip',
}

const seatPositions = [['window', '창가'], ['aisle', '통로'], ['middle', '가운데']]
const aircraftCheckWindow = 48 * 60 * 60 * 1000
const aircraftLookupMessages = {
  not_configured: '현재 기종 정보 서비스가 연결되지 않아 이 항공편의 좌석 배치를 확인할 수 없어요.',
  unavailable: '기종 정보 조회에 실패해 좌석 배치를 확인하지 못했어요. 잠시 후 다시 확인해 주세요.',
  not_provided: '정보 제공처에서 이 항공편에 해당하는 기종·기체번호를 확인하지 못했어요.',
  outside_window: '기종 정보는 출발일이 가까워지면 다시 조회해요. 제공처에 따라 확인 가능한 시점은 달라질 수 있어요.',
}

export default function SeatGuide({ flight, search, onFlightUpdate }) {
  const [layouts, setLayouts] = useState(null)
  const [loadError, setLoadError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshMessage, setRefreshMessage] = useState('')
  const [showSeatMap, setShowSeatMap] = useState(false)
  const [picked, setPicked] = useState(null)
  const refreshPending = useRef(false)
  const departureAt = flight?.scheduled_departure && search?.departure_date
    ? Date.parse(`${search.departure_date}T${flight.scheduled_departure}:00+09:00`)
    : NaN
  const refreshAircraft = useEffectEvent((signal) => {
    void refreshFlight(signal)
  })
  const flightLayouts = useMemo(
    () => layouts && flight ? layoutsForFlight(layouts, flight) : null,
    [layouts, flight],
  )

  const [detail, setDetail] = useState(null)
  const flightIdentity = flight && [search?.departure_date, flight.flight_number,
    flight.departure_airport, flight.arrival_airport, flight.scheduled_departure].join(':')
  const pickedId = picked && picked.flight === flightIdentity ? picked.id : ''
  const selected = flightLayouts?.layout || flightLayouts?.choices?.find((item) => item.id === pickedId)
    || seatLayoutPreview(flightLayouts)
  const selectedId = selected?.id
  useEffect(() => {
    if (!selectedId) return
    const controller = new AbortController()
    loadSeatLayout(selectedId, controller.signal).then((data) => {
      if (!controller.signal.aborted) setDetail(data)
    }).catch(() => {
      if (!controller.signal.aborted) setDetail({ id: selectedId, error: true })
    })
    return () => controller.abort()
  }, [selectedId])
  const hasFlight = Boolean(flight)
  useEffect(() => {
    if (!hasFlight) return
    let active = true
    loadSeatLayouts().then((data) => {
      if (active) setLayouts(data)
    }).catch(() => {
      if (active) setLoadError(true)
    })
    return () => { active = false }
  }, [hasFlight])

  useEffect(() => {
    if (!layouts) return
    const remaining = departureAt - Date.now()
    if (!Number.isFinite(remaining) || remaining <= 0) return
    const delay = Math.max(0, remaining - aircraftCheckWindow)
    if (delay > 2 ** 31 - 1) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      if (Date.now() < departureAt) refreshAircraft(controller.signal)
    }, delay)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [departureAt, layouts])

  async function refreshFlight(signal) {
    if (refreshPending.current) return
    refreshPending.current = true
    setRefreshing(true)
    setRefreshMessage('')
    try {
      const { data } = await fetchFlights(search.flightNumber || flight.flight_number, search.departure_date, signal)
      if (signal?.aborted) return
      if (!data) throw new Error('Flight lookup failed')
      const onSameRoute = (candidate) => candidate.departure_airport === flight.departure_airport
        && candidate.arrival_airport === flight.arrival_airport
      const routeFlights = data.flights.filter(onSameRoute)
      const sameTime = routeFlights.filter((candidate) => candidate.scheduled_departure === flight.scheduled_departure)
      const latest = sameTime.length === 1
        ? sameTime[0]
        : routeFlights.length === 1 && search.flights.filter(onSameRoute).length === 1 ? routeFlights[0] : null
      if (!latest) {
        setRefreshMessage('같은 항공편을 확인하지 못했어요. 항공편을 다시 조회해 주세요.')
        return
      }
      onFlightUpdate(flight, latest)
      setRefreshMessage(seatLayoutNotice(layoutsForFlight(layouts, latest), latest)
        || aircraftLookupMessages[latest.aircraft_lookup_status] || '운항 정보를 확인했지만 기종·기체번호는 확인되지 않았어요.')
    } catch {
      if (!signal?.aborted) setRefreshMessage('운항 정보를 다시 불러오지 못했어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      refreshPending.current = false
      setRefreshing(false)
    }
  }

  if (!flight) {
    return (
      <Panel title="이용할 항공편을 먼저 선택하세요">
        <a className="button" href={search?.flights.length ? '#result' : '#flight'}>
          {search?.flights.length ? '항공편 선택하기' : '항공편 조회하기'}
        </a>
      </Panel>
    )
  }

  if (loadError) {
    return <Panel title="좌석 정보를 불러오지 못했어요"><p>페이지를 새로고침해 주세요.</p></Panel>
  }
  if (!flightLayouts) return <p role="status">좌석 정보를 불러오는 중이에요.</p>

  const { airlineCode, basis, choices = [] } = flightLayouts
  const preview = !!selected && !flightLayouts.layout
  const layout = detail && detail.id === selectedId && !detail.error ? detail : null
  const bookingUrl = bookingLinks[airlineCode]
  const operatingFlight = flight.operating_flight?.replace(/\s+/g, '')
  const isCodeshare = operatingFlight && flightNumberKey(operatingFlight) !== flightNumberKey(flight.flight_number)
  const ticket = search?.ticket
  const assignedSeat = ticket?.seat && layout ? layout.seats[ticket.seat] : undefined
  const assignedPositions = seatPositions.filter(([trait]) => hasSeatTrait(assignedSeat, trait)).map(([, name]) => name)

  return (
    <div className="seat-guide">
      <Panel title="이용할 항공편">
        <div className="seat-flight">
          <div>
            <strong>{flight.flight_number} · {flight.departure_airport} → {flight.arrival_airport || '도착지 미확인'}</strong>
            <p className="field-help">
              {[search?.departure_date, flight.scheduled_departure, flight.airline].filter(Boolean).join(' · ')}
            </p>
            {isCodeshare && <p className="field-help">실제 운항편 {operatingFlight}</p>}
            {flight.aircraft_registration && <p className="field-help">기체 등록번호 {flight.aircraft_registration}</p>}
          </div>
          <a className="button secondary" href="#result">항공편 정보 보기</a>
        </div>
        {ticket && (ticket.seat ? (
          <p><strong>항공권 좌석 {ticket.seat}</strong>{assignedPositions.length > 0 && ` · ${assignedPositions.join(' / ')}`}</p>
        ) : <p className="field-help">항공권의 좌석 번호가 인식되지 않았어요. 좌석 번호 없이도 아래에서 추천받을 수 있어요.</p>)}
        {basis === 'registration' ? (
          <p className="field-help">등록번호로 확인한 좌석 배치 · {selected.title}</p>
        ) : basis === 'saved' ? (
          <p className="field-help">저장한 좌석 배치 · {selected.title}</p>
        ) : basis === 'aircraft' ? (
          <p className="field-help">기종 기준 좌석 배치 · {selected.title}</p>
        ) : choices.length ? (
          <label>{preview ? '다른 예시 배치와 비교' : '추천에 사용할 좌석 배치'}
            <select value={selectedId || ''} onChange={(event) => setPicked({ flight: flightIdentity, id: event.target.value })}>
              {!selectedId && <option value="">좌석 배치 선택</option>}
              {choices.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
            {!preview && <span className="field-help">{seatLayoutNotice(flightLayouts, flight)
              || aircraftLookupMessages[flight.aircraft_lookup_status]
              || '기종과 기체 등록번호가 제공되지 않아 배치를 확인하지 못했어요. 항공사 예약 내역과 일치하는 배치를 선택하세요.'}</span>}
          </label>
        ) : (
          <p className="field-help">{seatLayoutNotice(flightLayouts, flight)
            || aircraftLookupMessages[flight.aircraft_lookup_status]
            || '운항 정보에 기종과 기체 등록번호가 없어요. 항공사 예약 상세에서 좌석 배치를 확인하세요.'}</p>
        )}
        {preview && (
          <p className="field-help seat-example-notice" role="status"><strong>기종 기준 예시 · {selected.title}</strong><br />
            실제 기체의 좌석 배치는 미확정이에요. {choices.length}개 후보 중 {pickedId ? '선택한' : '첫 번째'} 배치로 추천을 미리 보여 드려요.
            실제 좌석 배치와 예약 가능 여부는 항공사에서 확인하세요. 기체번호가 제공되고 검증된 연결 자료가 있으면 해당 배치로 자동 전환해요.
          </p>
        )}
        <div className="actions">
          {layout && (
            <button className="button secondary" type="button" aria-expanded={showSeatMap}
              aria-controls="flight-seat-preview" onClick={() => setShowSeatMap((open) => !open)}>
              {showSeatMap ? '좌석표 닫기' : '좌석표 보기'}
            </button>
          )}
          {(!layout || choices.length > 0) && bookingUrl && (
            <a className="button secondary" href={bookingUrl} target="_blank" rel="noopener noreferrer">
              항공사 좌석표 확인
            </a>
          )}
          <button className="button secondary" type="button" disabled={refreshing} onClick={() => void refreshFlight()}>
            {refreshing ? '확인 중…' : '운항 정보 다시 확인'}
          </button>
        </div>
        {refreshMessage && (!preview || refreshMessage !== seatLayoutNotice(flightLayouts, flight))
          && <p className="field-help seat-refresh-message" role="status">{refreshMessage}</p>}
        {layout && (
          <div className="seat-preview" id="flight-seat-preview" hidden={!showSeatMap}>
            {showSeatMap && <PublishedSeatMap key={layout.id} layout={layout} bookingUrl={bookingUrl} />}
          </div>
        )}
      </Panel>
      {layout ? (
        <SeatRecommendation key={layout.id + ':' + (flight.aircraft_registration || '')} layout={layout} example={preview} />
      ) : selectedId ? (
        <p role="status">{detail?.id === selectedId && detail.error ? '좌석표를 불러오지 못했어요. 페이지를 새로고침해 주세요.' : '좌석표를 불러오는 중이에요.'}</p>
      ) : (
        <Panel title="좌석 선택 안내">
          <ul>
            <li>바깥 풍경을 보고 싶으면 창가 쪽을 확인하세요.</li>
            <li>자주 일어나거나 이동하려면 통로 쪽이 편해요.</li>
            <li>일행과 함께 앉으려면 같은 열에서 통로를 사이에 두지 않은 좌석을 찾아보세요.</li>
          </ul>
        </Panel>
      )}
    </div>
  )
}
