// 구글 로그인 버튼 (Google Identity Services). 추가 npm 패키지 없이 구글 공식 스크립트를 불러 쓴다.
// 클라이언트 ID 는 서버의 /api/auth/config 에서 받는다 (backend/api.env 의 GOOGLE_CLIENT_ID).
import { useEffect, useRef, useState } from 'react'
import { useAuth } from './AuthProvider.jsx'

const GSI_SRC = 'https://accounts.google.com/gsi/client'

function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve()
  let script = document.querySelector(`script[src="${GSI_SRC}"]`)
  if (!script) {
    script = document.createElement('script')
    script.src = GSI_SRC
    script.async = true
    document.head.appendChild(script)
  }
  return new Promise((resolve, reject) => {
    script.addEventListener('load', resolve, { once: true })
    script.addEventListener('error', () => reject(new Error('구글 로그인 스크립트를 불러오지 못했어요')), { once: true })
  })
}

export default function GoogleLoginButton({ onLoggedIn }) {
  const { config, loginWithGoogle } = useAuth()
  const box = useRef(null)
  const [error, setError] = useState('')
  const clientId = config.google_client_id

  useEffect(() => {
    if (!clientId) return
    let cancelled = false
    loadGsi()
      .then(() => {
        if (cancelled || !box.current) return
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: async ({ credential }) => {
            setError('')
            try {
              const user = await loginWithGoogle(credential)
              onLoggedIn?.(user)
            } catch {
              setError('로그인에 실패했어요. 잠시 후 다시 시도해 주세요.')
            }
          },
        })
        box.current.innerHTML = ''
        window.google.accounts.id.renderButton(box.current, {
          type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', locale: 'ko', width: 280,
        })
      })
      .catch((e) => !cancelled && setError(e.message))
    return () => { cancelled = true }
  }, [clientId, loginWithGoogle, onLoggedIn])

  if (!clientId) {
    return <p className="field-help">구글 로그인 준비 중이에요 (서버에 구글 클라이언트 ID가 아직 설정되지 않았어요).</p>
  }
  return (
    <div>
      <div ref={box} />
      {error && <p className="field-help" role="alert">{error}</p>}
    </div>
  )
}
