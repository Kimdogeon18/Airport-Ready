import { useEffect, useState } from 'react'
import { AuthContext } from './useAuth.js'

async function authRequest(path, options) {
  const response = await fetch('/api/auth/' + path, options)
  if (path === 'me' && response.status === 401) return null
  if (!response.ok) throw new Error('인증 요청을 처리하지 못했어요.')
  return response.status === 204 ? null : response.json()
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sessionError, setSessionError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    authRequest('me', { signal: controller.signal })
      .then((account) => { if (!controller.signal.aborted) setUser(account) })
      .catch(() => { if (!controller.signal.aborted) setSessionError(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  async function loginWithGoogle(credential) {
    const account = await authRequest('google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    })
    setUser(account)
    setSessionError(false)
  }

  async function logout() {
    await authRequest('logout', { method: 'POST' })
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, sessionError, loginWithGoogle, logout }}>
      {children}
    </AuthContext.Provider>
  )
}
