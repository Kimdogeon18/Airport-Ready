import { useCallback, useEffect, useState } from 'react'
import Panel from '../components/Panel.jsx'
import { useAuth } from '../auth/AuthProvider.jsx'
import { api, CHANNEL, kst } from '../alerts/api.js'

// 알림 종류 (backend/app/notify/messages.py TYPES 와 같은 키)
const alerts = [
  ['checkin', '온라인 체크인', '체크인이 열릴 때 알려 드려요.'],
  ['departure', '공항으로 출발할 시간', '출발시간 안내에서 계산한 권장 출발 시각에 알려 드려요.'],
  ['seat_reminder', '좌석 추천', '출발 하루 전에 추천 좌석을 다시 확인하라고 알려 드려요.'],
  ['flight_change', '항공편 변경', '게이트·출발 시각이 바뀌면 알려 드려요.'],
]

function tripLabel(t) {
  const when = t.departure_at ? kst(t.departure_at) : t.flight_date
  return `${t.flight_number} · ${when}${t.departure_airport ? ' · ' + t.departure_airport + ' 출발' : ''}`
}

export default function AlertSettings() {
  const { user, loading } = useAuth()
  const [trips, setTrips] = useState(null)
  const [tripId, setTripId] = useState(null)
  const [settings, setSettings] = useState([])
  const [busy, setBusy] = useState('')
  const [errors, setErrors] = useState({})
  const [testResult, setTestResult] = useState('')

  useEffect(() => {
    if (!user) return
    let alive = true
    api('/api/trips')
      .then((list) => {
        if (!alive) return
        setTrips(list)
        setTripId((current) => current ?? list[0]?.trip_id ?? null)
      })
      .catch(() => alive && setTrips([]))
    return () => { alive = false }
  }, [user])

  const loadSettings = useCallback(async (id) => {
    if (id == null) return setSettings([])
    setSettings(await api(`/api/notifications?trip_id=${id}`).catch(() => []))
  }, [])

  useEffect(() => {
    let alive = true
    if (tripId == null) return
    api(`/api/notifications?trip_id=${tripId}`)
      .then((list) => alive && setSettings(list))
      .catch(() => alive && setSettings([]))
    return () => { alive = false }
  }, [tripId])

  if (loading) return <Panel title="받을 알림"><p className="field-help">확인 중…</p></Panel>

  if (!user) {
    return (
      <Panel title="받을 알림">
        <p className="field-help">알림을 받으려면 먼저 로그인해 주세요. 구글로 로그인하면 Gmail로, 카카오로 로그인하면 카카오톡으로 알려 드려요.</p>
        <div className="actions"><a className="button" href="#login">로그인하기</a></div>
      </Panel>
    )
  }

  if (trips && trips.length === 0) {
    return (
      <Panel title="받을 알림">
        <p className="field-help">저장한 항공편이 없어요. 항공편을 조회한 뒤 "내 항공편으로 저장"을 눌러 주세요.</p>
        <div className="actions"><a className="button" href="#flight">항공편 조회하기</a></div>
      </Panel>
    )
  }

  const active = Object.fromEntries(settings.filter((s) => s.setting_status === 'active').map((s) => [s.notification_type, s]))

  async function toggle(type, on) {
    setBusy(type)
    setErrors((e) => ({ ...e, [type]: '' }))
    try {
      if (on) {
        await api('/api/notifications', { method: 'POST', body: { trip_id: tripId, notification_type: type, receive_consent: true } })
      } else if (active[type]) {
        await api(`/api/notifications/${active[type].notification_id}`, { method: 'DELETE' })
      }
      await loadSettings(tripId)
    } catch (e) {
      setErrors((prev) => ({ ...prev, [type]: e.message }))
    } finally {
      setBusy('')
    }
  }

  async function sendTest() {
    setTestResult('보내는 중…')
    try {
      const r = await api('/api/notifications/test', { method: 'POST' })
      setTestResult(`${CHANNEL[r.delivery_method]}로 테스트 알림을 보냈어요.`)
    } catch (e) {
      setTestResult(`보내지 못했어요: ${e.message}`)
    }
  }

  return (
    <Panel title="받을 알림">
      <p className="field-help">
        {user.notify_channel
          ? `알림은 ${CHANNEL[user.notify_channel]}로 보내 드려요.`
          : '알림을 받을 수단이 없어요. 카카오 로그인이면 카카오톡 메시지 전송에 동의해 주세요.'}
      </p>
      {trips && trips.length > 1 && (
        <label>
          알림을 받을 항공편
          <select value={tripId ?? ''} onChange={(e) => setTripId(Number(e.target.value))}>
            {trips.map((t) => <option key={t.trip_id} value={t.trip_id}>{tripLabel(t)}</option>)}
          </select>
        </label>
      )}
      {trips && trips.length === 1 && <p><strong>{tripLabel(trips[0])}</strong></p>}
      {alerts.map(([type, label, help]) => {
        const s = active[type]
        return (
          <div key={type}>
            <label className="option setting">
              <span>
                {label}
                <small className="field-help" style={{ display: 'block', margin: 0 }}>
                  {s?.scheduled_at ? `${kst(s.scheduled_at + 'Z')}에 보내요` : help}
                </small>
              </span>
              <input type="checkbox" checked={Boolean(s)} disabled={busy === type || !user.notify_channel}
                     onChange={(e) => toggle(type, e.target.checked)} />
            </label>
            {errors[type] && <p className="field-help" role="alert">{errors[type]}</p>}
          </div>
        )
      })}
      <div className="actions">
        <a className="button secondary" href="#inbox">받은 알림 보기</a>
        <button className="button secondary" type="button" onClick={sendTest} disabled={!user.notify_channel}>나에게 테스트 알림</button>
      </div>
      {testResult && <p className="field-help alert-note" role="status">{testResult}</p>}
    </Panel>
  )
}
