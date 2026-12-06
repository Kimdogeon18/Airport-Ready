import { useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import { api } from '../alerts/api.js'
import Panel from '../components/Panel.jsx'
import { notificationLoginHref, restoreNotification } from '../notificationNavigation.js'

function OpenForAccount({ notificationId, onOpen }) {
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    async function open() {
      try {
        const context = await api(`/api/notifications/${notificationId}/context`, { signal: controller.signal })
        const trip = await restoreNotification(context, controller.signal)
        if (!controller.signal.aborted) onOpen(trip, context.page)
      } catch (err) {
        if (!controller.signal.aborted) setError(err.status === 404
          ? '이 계정의 알림을 찾을 수 없어요. 알림을 받은 계정으로 로그인했는지 확인해 주세요.'
          : err.status === 401 ? '로그인이 만료됐어요. 다시 로그인해 주세요.' : err.message)
      }
    }
    void open()
    return () => controller.abort()
  }, [notificationId, onOpen, attempt])

  if (!error) return <p role="status">알림에 연결된 항공편과 화면을 불러오고 있어요.</p>
  return <Panel title="알림을 열지 못했어요">
    <p role="alert">{error}</p>
    <div className="actions">
      <button className="button secondary" onClick={() => { setError(''); setAttempt((value) => value + 1) }}>다시 시도</button>
      <a className="button secondary" href={notificationLoginHref(notificationId)}>로그인 확인</a>
      <a className="button secondary" href="#inbox">받은 알림 보기</a>
    </div>
  </Panel>
}

export default function NotificationOpen({ notificationId, onOpen }) {
  const { user, loading } = useAuth()
  if (!notificationId) return <Panel title="올바르지 않은 알림 주소예요"><a className="button" href="#inbox">받은 알림 보기</a></Panel>
  if (loading) return <p role="status">로그인 상태를 확인하고 있어요.</p>
  if (!user) return <Panel title="알림을 받은 계정으로 로그인하세요">
    <p>로그인하면 이 알림에 연결된 항공편 화면으로 바로 이동해요.</p>
    <a className="button" href={notificationLoginHref(notificationId)}>로그인</a>
  </Panel>
  return <OpenForAccount key={`${user.user_id}:${notificationId}`} notificationId={notificationId} onOpen={onOpen} />
}
