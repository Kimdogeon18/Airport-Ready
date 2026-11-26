export async function departureRequest(path, options) {
  let response
  try {
    response = await fetch('/api/departure/' + path, options)
  } catch {
    throw new Error('백엔드에 연결할 수 없어요. 백엔드가 실행 중인지 확인하세요.')
  }
  if (response.status === 404) {
    throw new Error('출발시간 API를 찾을 수 없어요. Airport Ready 백엔드를 재시작한 뒤 다시 시도하세요.')
  }
  const data = await response.json().catch(() => null)
  if (!data) throw new Error('백엔드 응답을 확인할 수 없어요. 백엔드가 실행 중인지 확인하세요.')
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : '입력값을 확인하세요.')
  return data
}
