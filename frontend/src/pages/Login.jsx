import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import Icon from '../components/Icon.jsx'
import { notificationReturnHash } from '../notificationNavigation.js'
import './Login.css'

function GoogleSignIn({ clientId, onSuccess, onError, onScriptLoadError }) {
  const container = useRef(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.floor(entry.contentRect.width))
    })
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="login-google" ref={container}>
      {width > 0 && (
        <GoogleOAuthProvider clientId={clientId} locale="ko" onScriptLoadError={onScriptLoadError}>
          {/* Google's medium button keeps the account name and email off the sign-in screen. */}
          <GoogleLogin key={width} text="signin_with" size="medium" width={width}
            auto_select={false} onSuccess={onSuccess} onError={onError} />
        </GoogleOAuthProvider>
      )}
    </div>
  )
}

export default function Login() {
  const { user, loading, sessionError, loginWithGoogle, logout } = useAuth()
  const [config, setConfig] = useState(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(() => new URLSearchParams(window.location.search).get('login_error') || '')
  const returnHash = notificationReturnHash(window.location.hash)
  const kakaoLoginUrl = '/api/auth/kakao/login?next=' + encodeURIComponent('/' + (returnHash || '#login'))
  const kakaoSwitchUrl = `${kakaoLoginUrl}&switch_account=true`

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
    <section className="login-screen" aria-labelledby="login-title">
      <div className="login-card">
        <div className="login-heading">
          <span className="icon-wrap"><Icon name="plane" size={24} /></span>
          <h1 id="login-title">{user ? '내 계정' : '로그인'}</h1>
        </div>
        {loading ? <p role="status">로그인 상태를 확인하고 있어요.</p> : user ? (
          <div className="login-account">
            <div>
              <p className="login-name">{user.display_name || user.email || 'Airport Ready 사용자'}</p>
              <p className="login-note">{user.auth_provider === 'kakao' ? '카카오' : 'Google'} 계정으로 로그인했어요.</p>
            </div>
            {returnHash && <a className="button" href={returnHash}>알림 관련 화면 보기</a>}
            <a className="button" href="#trips">내 항공편 보기</a>
            {user.auth_provider === 'kakao' && (
              <a className="button secondary" href={kakaoSwitchUrl}>다른 카카오 계정으로 로그인</a>
            )}
            <button className="button secondary" type="button" disabled={pending}
              onClick={() => changeSession(logout, '로그아웃하지 못했어요. 다시 시도하세요.')}>로그아웃</button>
          </div>
        ) : config ? (
          <div className="login-providers" aria-busy={pending}>
            {config.google_client_id ? (
              <GoogleSignIn
                clientId={config.google_client_id}
                onScriptLoadError={() => setError('Google 로그인 연결을 불러오지 못했어요. 새로고침한 뒤 다시 시도해 주세요.')}
                onSuccess={({ credential }) => changeSession(
                  async () => {
                    await loginWithGoogle(credential)
                    if (returnHash) window.location.hash = returnHash
                  }, 'Google 로그인에 실패했어요. 다시 시도하세요.',
                )}
                onError={() => setError('Google 로그인 창을 열지 못했어요.')}
              />
            ) : <p className="login-note">현재 Google 로그인을 사용할 수 없어요.</p>}
            {config.kakao_login ? (
              <>
                <a className="login-kakao" href={kakaoLoginUrl}>
                  <Icon name="chat" size={18} />
                  <span>카카오로 로그인</span>
                </a>
                <a className="button secondary" href={kakaoSwitchUrl}>다른 카카오 계정으로 로그인</a>
              </>
            ) : <p className="login-note">카카오 로그인 설정이 필요해요.</p>}
          </div>
        ) : !error && <p role="status">로그인 방법을 불러오고 있어요.</p>}
        {(error || (sessionError && !user)) && (
          <p className="login-error" role="alert">{error || '서버에서 로그인 상태를 확인하지 못했어요.'}</p>
        )}
      </div>
    </section>
  )
}
