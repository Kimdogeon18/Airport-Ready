// 항공편 조회 결과를 내 항공편으로 저장하는 버튼. 저장해야 알림을 걸 수 있다.
import { useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import { api } from './api.js'

export default function SaveTripButton({ flight, departureDate }) {
  const { user, loading } = useAuth()
  const [state, setState] = useState({ saving: false, saved: false, error: '' })

  if (loading) return null
  if (!user) {
    return <a className="button secondary" href="#login">로그인하고 내 항공편으로 저장</a>
  }
  if (state.saved) {
    return (
      <p className="field-help" role="status">
        내 항공편으로 저장했어요. <a href="#trips">내 항공편 보기 →</a>
      </p>
    )
  }

  async function save() {
    setState({ saving: true, saved: false, error: '' })
    try {
      await api('/api/trips', {
        method: 'POST',
        body: {
          flight_number: flight.flight_number,
          departure_date: departureDate,
          scheduled_departure: flight.scheduled_departure || null,
          departure_airport: flight.departure_airport || null,
          arrival_airport: flight.arrival_airport || null,
          terminal: flight.terminal || null,
          gate: flight.gate || null,
          aircraft_type: flight.aircraft_type || null,
          aircraft_registration: flight.aircraft_registration || null,
          status: flight.status || null,
        },
      })
      setState({ saving: false, saved: true, error: '' })
    } catch (e) {
      setState({ saving: false, saved: false, error: e.message })
    }
  }

  return (
    <>
      <button className="button secondary" type="button" onClick={save} disabled={state.saving}>
        {state.saving ? '저장 중…' : '내 항공편으로 저장'}
      </button>
      {state.error && <p className="field-help" role="alert">{state.error}</p>}
    </>
  )
}
