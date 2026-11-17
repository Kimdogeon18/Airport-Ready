import Panel from '../components/Panel.jsx'
import { useAuth } from '../auth/AuthProvider.jsx'
import GoogleLoginButton from '../auth/GoogleLoginButton.jsx'
import KakaoLoginButton from '../auth/KakaoLoginButton.jsx'

const CHANNEL = { email: 'Gmail', kakao: '카카오톡' }

export default function Login() {
  const { user, loading, logout } = useAuth()
  const loginError = new URLSearchParams(window.location.search).get('login_error')

  if (loading) {
    return <Panel title="계정 로그인"><p className="field-help">확인 중…</p></Panel>
  }

  if (user) {
    return (
      <Panel title="계정 로그인">
        <div className="login-fields">
          <p>
            <strong>{user.display_name || user.email}</strong> 님, 로그인되어 있어요
            ({user.auth_provider === 'kakao' ? '카카오' : '구글'} 계정).
          </p>
          <p className="field-help">
            {user.notify_channel
              ? `출발·체크인 알림은 ${CHANNEL[user.notify_channel]}로 보내 드려요.`
              : '알림을 받을 수단이 없어요. 카카오 로그인이면 카카오톡 메시지 전송에 동의해 주세요.'}
          </p>
          <button className="button secondary" type="button" onClick={logout}>로그아웃</button>
        </div>
      </Panel>
    )
  }

  return (
    <Panel title="계정 로그인">
      <div className="login-fields">
        <GoogleLoginButton onLoggedIn={() => { window.location.hash = 'home' }} />
        <KakaoLoginButton />
        {loginError && <p className="field-help" role="alert">{loginError}</p>}
        <p className="field-help">구글로 로그인하면 Gmail로, 카카오로 로그인하면 카카오톡으로 출발·체크인 알림을 받아요.</p>
      </div>
    </Panel>
  )
}
