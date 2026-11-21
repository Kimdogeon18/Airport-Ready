// 내 항공편·알림 API 호출 (담당: 이윤성). 로그인 쿠키를 같이 보낸다.
export async function api(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(path, {
    method,
    signal,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const detail = typeof data?.detail === 'string' ? data.detail : '요청을 처리하지 못했어요.'
    throw Object.assign(new Error(detail), { status: res.status })
  }
  return data
}

// UTC ISO 문자열 → 한국 시간 "11월 20일 10:30"
export function kst(iso) {
  if (!iso) return null
  return new Date(iso).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  })
}

export const CHANNEL = { email: 'Gmail', kakao: '카카오톡' }
