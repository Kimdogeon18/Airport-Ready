// 카카오 로그인 버튼. 카카오 로그인 페이지로 갔다가 서버(/api/auth/kakao/callback)를 거쳐 지금 화면으로 돌아온다.
// 카카오로 로그인하면 알림을 카카오톡 '나에게 보내기'로 받는다 (구글은 Gmail).
import { useAuth } from './AuthProvider.jsx'

export default function KakaoLoginButton() {
  const { config } = useAuth()
  if (!config.kakao_login) return null
  // 해시 주소(#login 등)를 유지해서 돌아온다
  const back = '/' + (window.location.hash || '')
  return (
    <a className="button kakao-login" href={`/api/auth/kakao/login?next=${encodeURIComponent(back)}`}>
      카카오로 로그인
    </a>
  )
}
