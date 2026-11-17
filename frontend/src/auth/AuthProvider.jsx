// 로그인 상태 (담당: 이윤성). main.jsx 에서 <AuthProvider> 로 앱을 감싸고, 화면에서는 useAuth() 를 쓴다.
//   const { user, loading, loginWithGoogle, logout } = useAuth()
//   user = { user_id, auth_provider: 'google'|'kakao', email, display_name, notify_channel: 'email'|'kakao'|null } 또는 null
// 세션은 서버가 HttpOnly 쿠키(ar_session)로 관리한다. vite.config.js 의 /api proxy 덕분에 같은 주소처럼 동작한다.
import { createContext, useCallback, useContext, useEffect, useState } from 'react'

const AuthContext = createContext(null)

async function call(path, options = {}) {
  const res = await fetch(path, { credentials: 'include', ...options })
  if (res.status === 401) return null
  if (!res.ok) throw new Error(`${path} 실패 (${res.status})`)
  return res.status === 204 ? null : res.json()
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [config, setConfig] = useState({ google_client_id: null, kakao_login: false })

  const refresh = useCallback(async () => {
    try {
      setUser(await call('/api/auth/me'))
    } catch {
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    call('/api/auth/me')
      .then((u) => alive && setUser(u))
      .catch(() => alive && setUser(null))
      .finally(() => alive && setLoading(false))
    call('/api/auth/config').then((c) => alive && c && setConfig(c)).catch(() => {})
    return () => { alive = false }
  }, [])

  const loginWithGoogle = useCallback(async (credential) => {
    const u = await call('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    })
    setUser(u)
    return u
  }, [])

  const logout = useCallback(async () => {
    await call('/api/auth/logout', { method: 'POST' })
    setUser(null)
  }, [])

  return (
    <AuthContext.Provider value={{ user, loading, config, loginWithGoogle, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth 는 <AuthProvider> 안에서만 쓸 수 있어요')
  return ctx
}
