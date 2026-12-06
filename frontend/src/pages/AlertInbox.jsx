import { useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import Panel from '../components/Panel.jsx'
import { notificationChannels, notificationRequest } from './notificationApi.js'
import { notificationHref } from '../notificationNavigation.js'

const deliveryLabels = {
  pending: '전송 중',
  sent: '전송 완료',
  failed: '전송 실패',
  unknown: '전송 결과 미확인',
}

export default function AlertInbox() {
  const { user, loading } = useAuth()
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    async function load() {
      try {
        const data = await notificationRequest('/inbox', { signal: controller.signal })
        if (!controller.signal.aborted) {
          setItems(data)
          setError('')
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message)
      }
    }
    void load()
    const timer = window.setInterval(load, 30_000)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [user])

  if (loading) return <p role="status">로그인 상태를 확인하고 있어요.</p>
  if (!user) return <Panel title="로그인이 필요해요"><a className="button" href="#login">로그인</a></Panel>

  return (
    <Panel title="받은 알림">
      {error && <p className="flight-error" role="alert">{error}</p>}
      {!items && !error && <p role="status">알림을 불러오고 있어요.</p>}
      {items?.length === 0 && <p className="field-help">받은 알림이 없어요.</p>}
      {items?.length > 0 && (
        <ul className="travel-alert-list">
          {items.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <p className="travel-alert-body">{item.body}</p>
                <p className="muted">{notificationChannels[item.channel]} · {
                  item.channel === 'in_app' && item.status === 'sent'
                    ? '도착'
                    : deliveryLabels[item.status] ?? deliveryLabels.unknown
                }</p>
              </div>
              {item.notification_id && <a className="button secondary" href={notificationHref(item.notification_id)}>관련 화면 보기</a>}
            </li>
          ))}
        </ul>
      )}
      <a className="button secondary" href="#alerts">알림 설정 보기</a>
    </Panel>
  )
}
