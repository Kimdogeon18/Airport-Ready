import { useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import Panel from '../components/Panel.jsx'
import { alertLabels, notificationChannels, notificationRequest } from './notificationApi.js'

const koreaTime = new Intl.DateTimeFormat('ko-KR', {
  month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Seoul',
})

export default function AlertSettings({ flight, search, recommendedLeaveAt }) {
  const { user, loading } = useAuth()
  const [alerts, setAlerts] = useState([])
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [deliveryFeedback, setDeliveryFeedback] = useState(() => {
    const message = new URLSearchParams(window.location.search).get('login_error')
    return message ? { message, failed: true } : null
  })
  const [type, setType] = useState('checkin')
  const [checkedAt, setCheckedAt] = useState(Date.now)
  const canScheduleDeparture = Date.parse(recommendedLeaveAt) > checkedAt

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.has('login_error')) {
      url.searchParams.delete('login_error')
      window.history.replaceState(null, '', url)
    }
  }, [])

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    notificationRequest('', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setAlerts(data) })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [user])

  async function changeAlert(action, successMessage) {
    setPending(true)
    setError('')
    setNotice('')
    try {
      const result = await action()
      setNotice(successMessage(result))
      setAlerts(await notificationRequest())
    } catch (err) {
      setError(err.message)
    } finally {
      setPending(false)
    }
  }

  async function testDelivery() {
    setPending(true)
    setDeliveryFeedback(null)
    try {
      const { delivery_method: method } = await notificationRequest('/test', { method: 'POST' })
      const message = method === 'email'
        ? '테스트 이메일을 보냈어요. 로그인한 Google 계정의 메일함을 확인하세요.'
        : '테스트 알림을 보냈어요. 카카오톡 나와의 채팅을 확인하세요.'
      setDeliveryFeedback({ message, failed: false })
    } catch (err) {
      setDeliveryFeedback({ message: err.message, failed: true })
    } finally {
      setPending(false)
    }
  }

  function save(event) {
    event.preventDefault()
    const now = Date.now()
    setCheckedAt(now)
    if (type === 'departure' && !(Date.parse(recommendedLeaveAt) > now)) {
      setError('권장 출발시간을 다시 계산해 주세요.')
      return
    }
    const consent = new FormData(event.currentTarget).has('consent')
    void changeAlert(() => notificationRequest('/flight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        flight_number: flight.flight_number,
        flight_date: search.departure_date,
        departure_airport: flight.departure_airport,
        arrival_airport: /^[A-Z]{3}$/.test(flight.arrival_airport) ? flight.arrival_airport : null,
        scheduled_departure: flight.scheduled_departure,
        terminal: flight.terminal || null,
        gate: flight.gate ? String(flight.gate) : null,
        notification_type: type,
        recommended_leave_at: type === 'departure' ? recommendedLeaveAt : undefined,
        receive_consent: consent,
      }),
    }), ({ delivery_method: method }) => `알림을 예약했어요. 수신 방법 · ${notificationChannels[method]}`)
  }

  if (loading) return <p role="status">로그인 상태를 확인하고 있어요.</p>
  if (!user) return <Panel title="여행 알림을 받으려면 로그인하세요"><a className="button" href="#login">로그인</a></Panel>

  const schedulable = flight?.departure_airport && flight.scheduled_departure
    && flight.source !== 'saved' && !flight.status?.includes('결항')
  const active = alerts.filter(({ setting_status: status }) => status === 'active')
  const channel = user.notify_channel ?? 'in_app'
  const usesKakao = user.auth_provider === 'kakao'

  return (
    <>
      <Panel title={usesKakao ? '카카오톡 알림' : '이메일 알림'}>
        {channel !== 'in_app' && (
          <button className="button secondary" type="button" disabled={pending} onClick={testDelivery}>
            {usesKakao ? '테스트 알림 보내기' : '테스트 이메일 보내기'}
          </button>
        )}
        {channel === 'in_app' && usesKakao && (
          <>
            <p className="field-help">카카오톡으로 받으려면 메시지 전송에 동의해 주세요.</p>
            <a className="button secondary" href="/api/auth/kakao/talk-consent">카카오톡 알림 연결</a>
          </>
        )}
        {channel === 'in_app' && !usesKakao && (
          <p className="field-help">
            {user.email ? '서버에 이메일 발송 계정이 설정되면 테스트할 수 있어요.' : '이메일 주소가 확인된 Google 계정으로 로그인해 주세요.'}
          </p>
        )}
        {deliveryFeedback && (
          <p className={deliveryFeedback.failed ? 'flight-error' : 'field-help'} role={deliveryFeedback.failed ? 'alert' : 'status'}>
            {deliveryFeedback.message}
          </p>
        )}
      </Panel>
      <Panel title="알림 예약">
        {schedulable ? (
          <form onSubmit={save}>
            <p className="field-help">{flight.flight_number} · {search.departure_date} · {flight.departure_airport} 출발</p>
            <label>알림 종류
              <select value={type} disabled={pending} onChange={(event) => {
                setType(event.target.value)
                setCheckedAt(Date.now())
              }}>
                {Object.entries(alertLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {type === 'departure' && (
              canScheduleDeparture ? <p className="field-help">권장 출발 {koreaTime.format(new Date(recommendedLeaveAt))}</p>
                : <div>
                  <p className="field-help">{recommendedLeaveAt
                    ? '계산한 출발시간이 지났어요. 출발시간을 다시 확인해 주세요.'
                    : '권장 출발시간을 먼저 계산하면 알림을 예약할 수 있어요.'}</p>
                  <a className="button secondary" href="#departure">권장 출발시간 계산하기</a>
                </div>
            )}
            {type === 'checkin' && <p className="field-help">항공사별 체크인 시작 기준으로 예약해요.</p>}
            <p className="field-help">
              <strong>수신 방법 · {notificationChannels[channel]}</strong>
              {channel === 'in_app' ? ' · 이 사이트의 받은 알림에서 확인할 수 있어요.' : ' · 발송 결과는 받은 알림에서 확인할 수 있어요.'}
            </p>
            <label className="option"><input name="consent" type="checkbox" required disabled={pending} /> 이 알림을 받는 데 동의해요</label>
            <button className="button" type="submit" disabled={pending || (type === 'departure' && !canScheduleDeparture)}>알림 예약</button>
          </form>
        ) : flight?.source === 'saved' ? (
          <a className="button secondary" href="#flight">최신 항공편 조회하기</a>
        ) : (
          <a className="button secondary" href={search?.flights.length ? '#result' : '#flight'}>항공편 선택하기</a>
        )}
        {error && <p className="flight-error" role="alert">{error}</p>}
        {notice && <p className="field-help" role="status">{notice}</p>}
      </Panel>
      <Panel title="예약된 알림">
        {active.length ? (
          <ul className="travel-alert-list">
            {active.map((alert) => (
              <li key={alert.notification_id}>
                <div>
                  <strong>{alertLabels[alert.notification_type]}</strong>
                  <p className="muted">{alert.flight_number} · {alert.scheduled_at ? koreaTime.format(new Date(alert.scheduled_at)) : '운항 정보 변경 시'} · {notificationChannels[alert.delivery_method]}</p>
                </div>
                <button className="button secondary" type="button" disabled={pending} onClick={() => changeAlert(
                  () => notificationRequest('/' + alert.notification_id, { method: 'DELETE' }), () => '알림을 취소했어요.',
                )}>취소</button>
              </li>
            ))}
          </ul>
        ) : <p className="field-help">예약된 알림이 없어요.</p>}
        <a className="button secondary" href="#inbox">받은 알림 보기</a>
      </Panel>
    </>
  )
}
