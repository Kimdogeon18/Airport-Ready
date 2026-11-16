import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google'
import { useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import Panel from '../components/Panel.jsx'

export default function Login() {
  const { user, loading, sessionError, loginWithGoogle, logout } = useAuth()
  const [config, setConfig] = useState(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(() => new URLSearchParams(window.location.search).get('login_error') || '')

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.has('login_error')) {
      url.searchParams.delete('login_error')
      window.history.replaceState(null, '', url)
    }
    if (user) return
    const controller = new AbortController()
    fetch('/api/auth/config', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then((settings) => { if (!controller.signal.aborted) setConfig(settings) })
      .catch(() => {
        if (!controller.signal.aborted) setError('로그인 설정을 불러오지 못했어요. 잠시 후 다시 시도하세요.')
      })
    return () => controller.abort()
  }, [user])

  async function changeSession(action, failureMessage) {
    setError('')
    setPending(true)
    try {
      await action()
    } catch {
      setError(failureMessage)
    } finally {
      setPending(false)
    }
  }

  return (
    <Panel title={user ? '내 계정' : '계정 로그인'}>
      <div className="login-fields">
        {loading ? <p role="status">로그인 상태를 확인하고 있어요.</p> : user ? (
          <>
            <p><strong>{user.display_name || user.email || 'Airport Ready 사용자'}</strong></p>
            <p className="muted">{user.auth_provider === 'kakao' ? '카카오' : 'Google'} 계정으로 로그인했어요.</p>
            <button className="button secondary" type="button" disabled={pending}
              onClick={() => changeSession(logout, '로그아웃하지 못했어요. 다시 시도하세요.')}>로그아웃</button>
          </>
        ) : config && (
          <div className="login-providers" aria-busy={pending}>
            {config.google_client_id ? (
              <GoogleOAuthProvider clientId={config.google_client_id}>
                <GoogleLogin
                  locale="ko"
                  onSuccess={({ credential }) => changeSession(
                    () => loginWithGoogle(credential), 'Google 로그인에 실패했어요. 다시 시도하세요.',
                  )}
                  onError={() => setError('Google 로그인 창을 열지 못했어요.')}
                />
              </GoogleOAuthProvider>
            ) : <p className="muted">Google 로그인 설정이 필요해요.</p>}
            {config.kakao_login ? (
              <a className="button login-kakao" href="/api/auth/kakao/login?next=%2F%23login">카카오로 로그인</a>
            ) : <p className="muted">카카오 로그인 설정이 필요해요.</p>}
          </div>
        )}
        {(error || (sessionError && !user)) && (
          <p className="login-error" role="alert">{error || '서버에서 로그인 상태를 확인하지 못했어요.'}</p>
        )}
      </div>
    </Panel>
  )
}
