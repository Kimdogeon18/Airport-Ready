// 머리글 오른쪽 로그인 버튼. 로그인했으면 이름을 보여 주고, 누르면 계정 화면(로그아웃 있음)으로 간다.
import { useAuth } from './AuthProvider.jsx'

export default function HeaderLogin({ current }) {
  const { user } = useAuth()
  return (
    <a className="login" href="#login" aria-current={current ? 'page' : undefined}>
      {user ? `${user.display_name || user.email} 님` : '로그인'}
    </a>
  )
}
