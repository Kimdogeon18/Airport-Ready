export const alertLabels = {
  checkin: '온라인 체크인 시작',
  departure: '공항으로 출발할 시간',
  seat_reminder: '좌석 추천 확인',
  flight_change: '항공편 변경',
}

export const notificationChannels = { kakao: '카카오톡', email: '이메일', in_app: '받은 알림' }

export async function notificationRequest(path = '', options) {
  const response = await fetch('/api/notifications' + path, options)
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : '알림 요청을 처리하지 못했어요.')
  return data
}
