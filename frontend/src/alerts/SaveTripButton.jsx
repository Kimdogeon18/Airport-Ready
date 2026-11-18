// 항공편 조회 결과를 내 항공편으로 저장하는 버튼. 저장해야 알림을 걸 수 있다.
import { useState } from 'react'
import { useAuth } from '../auth/AuthProvider.jsx'
import { api } from './api.js'

export default function SaveTripButton({ flight, departureDate }) {
  const { user, loading } = useAuth()
  const [state, setState] = useState({ saving: false, saved: false, error: '' })
  const [trip, setTrip] = useState(null)
  const [layoutNote, setLayoutNote] = useState('')

  if (loading) return null
  if (!user) {
    return <a className="button secondary" href="#login">로그인하고 내 항공편으로 저장</a>
  }
  async function chooseLayout(layoutId) {
    setLayoutNote('')
    try {
      const updated = await api(`/api/trips/${trip.trip_id}/layout`, { method: 'PUT', body: { layout_id: Number(layoutId) } })
      setTrip({ ...trip, layout_id: updated.layout_id })
      setLayoutNote('좌석 배치를 정했어요.')
    } catch (e) {
      setLayoutNote(e.message)
    }
  }

  if (state.saved) {
    const layout = trip?.layout
    return (
      <>
        <p className="field-help" role="status">
          내 항공편으로 저장했어요. <a href="#alerts">알림 설정하기 →</a>
        </p>
        {layout?.reason === 'multiple_layouts' && (
          <label className="field-help">
            이 기종은 좌석 배치가 {layout.candidates.length}가지예요. 탑승권·예약 화면의 좌석 수를 보고 골라 주세요.{' '}
            <select value={trip.layout_id ?? ''} onChange={(e) => e.target.value && chooseLayout(e.target.value)}>
              <option value="">모르겠어요 (모든 배치에 있는 좌석만 추천)</option>
              {layout.candidates.map((c) => (
                <option key={c.layout_id} value={c.layout_id}>{c.display_name || c.layout_version}</option>
              ))}
            </select>
          </label>
        )}
        {layoutNote && <p className="field-help" role="status">{layoutNote}</p>}
      </>
    )
  }

  async function save() {
    setState({ saving: true, saved: false, error: '' })
    try {
      const saved = await api('/api/trips', {
        method: 'POST',
        body: {
          flight_number: flight.flight_number,
          departure_date: departureDate,
          scheduled_departure: flight.estimated_departure || flight.scheduled_departure || null,
          departure_airport: flight.departure_airport || null,
          arrival_airport: flight.arrival_airport || null,
          terminal: flight.terminal || null,
          gate: flight.gate || null,
          aircraft_type: flight.aircraft_type || null,
          aircraft_registration: flight.aircraft_registration || null,
          status: flight.status || null,
        },
      })
      setTrip(saved)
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
