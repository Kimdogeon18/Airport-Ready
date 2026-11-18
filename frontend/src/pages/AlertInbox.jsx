import { useEffect, useState } from 'react'
import Panel from '../components/Panel.jsx'
import { useAuth } from '../auth/AuthProvider.jsx'
import { api, CHANNEL, kst } from '../alerts/api.js'

const STATUS = { sent: '보냄', failed: '보내지 못함', pending: '보내는 중', unknown: '확인 중' }

export default function AlertInbox() {
  const { user, loading } = useAuth()
  const [items, setItems] = useState(null)

  useEffect(() => {
    if (!user) return
    let alive = true
    api('/api/notifications/deliveries').then((list) => alive && setItems(list)).catch(() => alive && setItems([]))
    return () => { alive = false }
  }, [user])

  if (loading) return <Panel title="받은 알림"><p className="field-help">확인 중…</p></Panel>

  if (!user) {
    return (
      <Panel title="받은 알림">
        <p className="field-help">로그인하면 받은 알림을 볼 수 있어요.</p>
        <div className="actions"><a className="button" href="#login">로그인하기</a></div>
      </Panel>
    )
  }

  if (items && items.length === 0) {
    return (
      <Panel title="받은 알림이 없어요">
        <a className="button secondary" href="#alerts">알림 설정 보기</a>
      </Panel>
    )
  }

  return (
    <Panel title="받은 알림">
      {!items && <p className="field-help">불러오는 중…</p>}
      {items?.map((n) => (
        <article key={n.delivery_id} className="option setting" style={{ display: 'block' }}>
          <strong>{n.title}</strong>
          <p style={{ margin: '4px 0', whiteSpace: 'pre-line' }}>{n.body}</p>
          <small className="field-help">
            {kst(n.sent_at)} · {CHANNEL[n.delivery_method] || n.delivery_method} · {STATUS[n.status] || n.status}
          </small>
        </article>
      ))}
      <div className="actions"><a className="button secondary" href="#alerts">알림 설정 보기</a></div>
    </Panel>
  )
}
