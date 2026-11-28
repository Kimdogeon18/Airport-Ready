import { useEffect, useRef, useState } from 'react'
import Panel from '../components/Panel.jsx'

const REFRESH_INTERVAL = 60_000
const STALE_AFTER = 5 * REFRESH_INTERVAL
const koreaTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const stageTitles = {
  'check-in': '체크인 → 신분확인',
  security: '신분확인 → 보안검색',
  boarding: '보안검색 → 탑승',
}

function DomesticStages({ result }) {
  const stages = result.stages ?? [{ id: 'security', level: result.level }]
  return (
    <>
      <p className="muted">국내선 탑승수속 구간별 현황</p>
      <ul className="airport-security-grid">
        {stages.map(({ id, level, duration_seconds: seconds }) => (
          <li key={id} className={id === 'security' ? 'airport-security-main-stage' : undefined}>
            <h3>{stageTitles[id]}</h3>
            <p>{seconds ? <><strong>약 {Math.round(seconds / 60) || 1}분</strong> 평균 소요</> : '평균 소요시간 미집계'}</p>
            <p>{level ? `혼잡도 ${level}단계` : '혼잡 단계 미집계'}</p>
          </li>
        ))}
      </ul>
      {result.duration_observed_at && result.level_observed_at && result.duration_observed_at !== result.level_observed_at && (
        <p className="muted">혼잡도 {result.level_observed_at} · 평균 소요시간 {result.duration_observed_at} 기준</p>
      )}
    </>
  )
}

function Checkpoints({ checkpoints }) {
  return (
    <ul className="airport-security-grid">
      {checkpoints.map((checkpoint) => (
        <li key={checkpoint.id}>
          <h3>{checkpoint.label}</h3>
          {checkpoint.wait_minutes != null ? (
            <p><strong>{checkpoint.wait_minutes}분</strong> 대기</p>
          ) : (
            <p>{checkpoint.operating === false ? '운영시간 외' : '대기시간 미제공'}</p>
          )}
          {checkpoint.waiting_people != null && <p>대기 {checkpoint.waiting_people}명</p>}
          <p className="muted">{checkpoint.observed_at && `${checkpoint.observed_at} 기준`}</p>
        </li>
      ))}
    </ul>
  )
}

export default function AirportSecurity({ flight, airport }) {
  const [result, setResult] = useState(null)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const refresh = useRef(null)
  const code = flight.departure_airport
  const flightType = airport.flightType
  const terminal = airport.terminal
  const available = code === 'ICN' ? Boolean(terminal) : Boolean(airport.map && flightType === 'domestic')

  useEffect(() => {
    if (!available) return
    const query = new URLSearchParams(terminal ? { terminal } : { flight_type: flightType })
    let controller
    let timer

    async function load() {
      if (controller || document.hidden) return
      window.clearTimeout(timer)
      controller = new AbortController()
      const { signal } = controller
      setRefreshing(true)

      try {
        const response = await fetch(`/api/airports/${encodeURIComponent(code)}/security?${query}`, {
          signal, cache: 'no-store',
        })
        if (!response.ok) throw new Error('Security status unavailable')
        const data = await response.json()
        if (!signal.aborted) {
          setResult({ ...data, receivedAt: Date.now() })
          setFailed(false)
        }
      } catch {
        if (!signal.aborted) setFailed(true)
      } finally {
        controller = null
        if (!signal.aborted) {
          setRefreshing(false)
          if (!document.hidden) timer = window.setTimeout(load, REFRESH_INTERVAL)
        }
      }
    }

    function updateVisibility() {
      if (document.hidden) window.clearTimeout(timer)
      else load()
    }

    refresh.current = load
    load()
    document.addEventListener('visibilitychange', updateVisibility)
    return () => {
      controller?.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', updateVisibility)
      refresh.current = null
    }
  }, [available, code, flightType, terminal])

  if (!available || result?.status === 'unsupported') {
    const message = code === 'ICN' ? '터미널이 확인되면 출국장 혼잡도를 볼 수 있어요.'
      : airport.map && flightType === 'international' ? '연결된 한국공항공사 혼잡도 API는 국내선 수치만 제공해요. 아래 지도에서 국제선 보안검색장 위치를 확인하세요.'
        : airport.map ? '국내선 여부가 확인되면 보안검색 혼잡도를 볼 수 있어요.'
          : '이 공항의 혼잡도 데이터는 현재 제공하지 않아요.'
    return <Panel title="보안검색 혼잡도"><p className="muted">{message}</p></Panel>
  }

  const hasData = result?.status === 'ok'
  const lastObserved = Math.max(0, ...(result?.checkpoints || []).map(({ observed_timestamp: timestamp }) => Date.parse(timestamp) || 0))
  const delayed = Boolean(lastObserved && result.receivedAt - lastObserved > STALE_AFTER)
  const observation = lastObserved ? koreaTime.format(lastObserved) : result?.observed_at
  const title = code === 'ICN' ? '실시간 출국장 혼잡도' : '실시간 보안검색 혼잡도'
  return (
    <Panel title={title}>
      <div className="airport-live-status">
        <div aria-live="polite">
          {hasData && <p><strong>{observation ? `공항 집계 ${observation} (한국시간)` : '공항 집계 시각 미제공'}</strong></p>}
          <p className="muted">화면을 보고 있는 동안 1분마다 자동 갱신</p>
          {failed && <p className="airport-update-notice">{hasData ? '갱신에 실패했어요. 마지막으로 받은 정보를 표시하고 있어요.' : '혼잡도를 불러오지 못했어요.'}</p>}
          {!failed && delayed && <p className="airport-update-notice">공항의 최신 집계가 지연되고 있어요.</p>}
        </div>
        <button type="button" className="button secondary" disabled={refreshing} onClick={() => refresh.current?.()}>
          {refreshing ? '갱신 중…' : '지금 갱신'}
        </button>
      </div>
      <div aria-busy={refreshing}>
        {!result && !failed && <p className="muted">공항 혼잡도를 불러오는 중이에요.</p>}
        {result?.operating === false && (
          <p className="muted">공항에서 소요시간을 미운영으로 표시하고 있어요.</p>
        )}
        {result?.status === 'unavailable' && result.operating !== false && (
          <p className="muted">{code === 'ICN' ? '현재 집계된 혼잡도 정보가 없어요.'
            : `공항에서 현재 집계한 국내선 혼잡도와 소요시간이 없어요.${observation ? ` (${observation} 응답 기준)` : ''}`}</p>
        )}
        {result?.source === 'incheon' && <Checkpoints checkpoints={result.checkpoints} />}
        {hasData && result.source === 'kac' && <DomesticStages result={result} />}
        {hasData && <p className="muted">{code === 'ICN' ? '인천국제공항공사' : '한국공항공사'} 제공 · 공항 집계 시점의 현황</p>}
      </div>
      {airport.domesticSecurity && (
        <a className="button secondary" href={airport.domesticSecurity} target="_blank" rel="noreferrer">
          공항 공식 출발장 소요시간
        </a>
      )}
    </Panel>
  )
}
