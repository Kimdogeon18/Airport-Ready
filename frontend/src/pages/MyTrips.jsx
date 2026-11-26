import { useEffect, useRef, useState } from 'react'
import { api } from '../alerts/api.js'
import { useAuth } from '../auth/useAuth.js'
import Panel from '../components/Panel.jsx'
import { fetchFlights } from '../flightApi.js'

const departureClock = new Intl.DateTimeFormat('ko-KR', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Seoul',
})

function savedFlight(trip) {
  return {
    flight_number: trip.flight_number,
    departure_airport: trip.departure_airport,
    arrival_airport: trip.arrival_airport,
    scheduled_departure: trip.departure_at ? departureClock.format(new Date(trip.departure_at)) : null,
    terminal: trip.terminal,
    gate: trip.gate,
    aircraft_type: trip.aircraft_type,
    aircraft_registration: trip.aircraft_registration,
    seat_layout: trip.seat_layout,
    status: trip.flight_status,
    source: 'saved',
  }
}

function matchingFlights(trip, flights) {
  return flights.filter((flight) => (
    (!trip.departure_airport || flight.departure_airport === trip.departure_airport)
    && (!trip.arrival_airport || flight.arrival_airport === trip.arrival_airport)
  ))
}

function SavedFlights({ onOpen }) {
  const [list, setList] = useState({ trips: null, error: '' })
  const [attempt, setAttempt] = useState(0)
  const [opening, setOpening] = useState(null)
  const lookup = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    api('/api/trips', { signal: controller.signal })
      .then((trips) => {
        if (!Array.isArray(trips)) throw new Error('저장한 항공편 목록을 불러오지 못했어요.')
        if (!controller.signal.aborted) setList({ trips, error: '' })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setList({ trips: null, error: error.message })
      })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => () => lookup.current?.abort(), [])

  async function openTrip(trip) {
    if (lookup.current) return
    const controller = new AbortController()
    lookup.current = controller
    setOpening(trip.trip_id)
    let flights = []
    try {
      const { data } = await fetchFlights(trip.flight_number, trip.flight_date, controller.signal)
      flights = matchingFlights(trip, data?.flights ?? [])
    } catch {
      // The saved route is still available when the flight provider is down.
    } finally {
      lookup.current = null
      if (!controller.signal.aborted) setOpening(null)
    }

    if (controller.signal.aborted) return
    onOpen({
      flightNumber: trip.flight_number,
      departure_date: trip.flight_date,
      flights: flights.length ? flights : [savedFlight(trip)],
    })
  }

  if (list.error) return (
    <Panel title="저장한 항공편을 불러오지 못했어요">
      <p role="alert">{list.error}</p>
      <button className="button secondary" type="button" onClick={() => {
        setList({ trips: null, error: '' })
        setAttempt((value) => value + 1)
      }}>다시 시도</button>
    </Panel>
  )
  if (!list.trips) return <p role="status">저장한 항공편을 불러오고 있어요.</p>
  if (!list.trips.length) return (
    <Panel title="저장한 항공편이 없어요">
      <p className="field-help">항공편 조회 결과에서 내 항공편으로 저장할 수 있어요.</p>
      <a className="button" href="#flight">항공편 조회하기</a>
    </Panel>
  )

  return (
    <ul className="travel-alert-list">
      {list.trips.map((trip) => (
        <li key={trip.trip_id}>
          <div>
            <strong>{trip.flight_number}</strong>
            <p className="muted">
              {trip.departure_airport || '미확인'} → {trip.arrival_airport || '미확인'}
              {' · '}{trip.flight_date}
            </p>
          </div>
          <button className="button secondary" type="button" disabled={opening !== null} onClick={() => openTrip(trip)}>
            {opening === trip.trip_id ? '확인 중…' : '열기'}
          </button>
        </li>
      ))}
    </ul>
  )
}

export default function MyTrips({ onOpen }) {
  const { user, loading } = useAuth()
  if (loading) return <p role="status">로그인 상태를 확인하고 있어요.</p>
  if (!user) return <Panel title="저장한 항공편을 보려면 로그인하세요"><a className="button" href="#login">로그인</a></Panel>
  return <SavedFlights key={user.user_id} onOpen={onOpen} />
}
