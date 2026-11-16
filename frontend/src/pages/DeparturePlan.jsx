import { useRef, useState } from 'react'
import ClearableInput from '../components/ClearableInput.jsx'
import Icon from '../components/Icon.jsx'
import Panel from '../components/Panel.jsx'
import './DeparturePlan.css'

// These durations match the calculation in backend/app/departure.py.
const airportTasks = [
  { value: 'meal', label: '식사', minutes: 45 },
  { value: 'shopping', label: '면세점', minutes: 20 },
  { value: 'exchange', label: '환전', minutes: 15 },
  { value: 'lounge', label: '라운지', minutes: 30 },
]
const minuteLabels = {
  travel: '이동', check_in: '현장 체크인',
  baggage: '수하물 위탁', tasks: '공항에서 할 일', extra: '추가 여유시간',
}
const dateTime = new Intl.DateTimeFormat('ko-KR', {
  month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'Asia/Seoul',
})
const transitModes = { BUS: '버스', SUBWAY: '지하철·철도', WALKING: '도보' }
const isTransitRide = ({ mode }) => mode === 'BUS' || mode === 'SUBWAY'

function TransitDirections({ route }) {
  const firstRide = route.steps.findIndex(isTransitRide)
  return (
    <section className="departure-transit" aria-labelledby="departure-transit-title">
      <header>
        <div>
          <h3 id="departure-transit-title">공항까지 대중교통 경로</h3>
          <p className="muted">
            약 {route.duration_min}분{route.transfers != null && (' · 환승 ' + route.transfers + '회')}
          </p>
        </div>
        {route.map_url && (
          <a className="button secondary" href={route.map_url} target="_blank" rel="noreferrer">카카오맵에서 보기</a>
        )}
      </header>
      {route.steps.length > 0 && (
        <ol className="departure-transit-steps">
          {route.steps.map((step, index) => {
            const ride = isTransitRide(step)
            const transfer = ride && index > firstRide
            const hasStops = ride && step.board_at && step.exit_at
            return (
              <li key={index}>
                <span className="departure-transit-number" aria-hidden="true">{index + 1}</span>
                <div>
                  <strong>{transitModes[step.mode] || '이동'}{step.lines.length > 0 && ' · ' + step.lines.join(' / ')}</strong>
                  {hasStops ? (
                    <p>{step.board_at}에서 {transfer ? '환승' : '탑승'} → {step.exit_at}에서 하차</p>
                  ) : step.guidance && <p>{step.guidance}</p>}
                </div>
                {step.minutes != null && <span className="muted">약 {step.minutes}분</span>}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

function travelSource(result) {
  if (result.source === 'kakao_transit') return '카카오맵 대중교통 경로 기준. 이른 아침이나 늦은 밤에는 운행시간을 확인하세요.'
  if (result.source === 'kakao') return '카카오모빌리티의 현재 교통 기준 · ' + result.distance_km + ' km'
  return '직접 입력한 이동 시간 기준'
}

async function departureRequest(path, options) {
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

function DepartureResult({ result }) {
  return (
    <section className="departure-result" aria-label="출발시간 계산 결과" aria-live="polite">
      <dl className="departure-times">
        <div><dt>권장 출발</dt><dd>{dateTime.format(new Date(result.leave_at))}</dd></div>
        <div><dt>권장 공항 도착</dt><dd>{dateTime.format(new Date(result.arrive_at))}</dd></div>
        <div><dt>권장 보안검색 줄 도착</dt><dd>{dateTime.format(new Date(result.security_at))}</dd></div>
      </dl>
      {result.leave_time_passed && <p role="status">권장 출발 시간이 지났어요. 지금 출발해도 제시간에 도착하기 어려울 수 있어요.</p>}
      <p className="field-help">
        {travelSource(result)} · 한국시간
      </p>
      <ul className="departure-breakdown">
        {Object.entries(minuteLabels).filter(([key]) => key === 'travel' || result.minutes[key]).map(([key, label]) => (
          <li key={key}>{label} {result.minutes[key]}분</li>
        ))}
        {result.security.status === 'ok' && <li>실시간 혼잡 반영 {result.security.minutes}분</li>}
      </ul>
      {result.security.status === 'ok' ? (
        <p className="field-help">
          {result.security.source === 'incheon'
            ? `현재 대기가 가장 짧은 ${result.security.checkpoint} · ${result.security.minutes}분 대기`
            : `신분확인부터 보안검색까지 평균 약 ${result.security.minutes}분`}
          {' · '}{dateTime.format(new Date(result.security.observed_at))} 집계. 실제 도착 시점의 혼잡도는 달라질 수 있어요.
        </p>
      ) : (
        <p className="field-help">
          {result.security.status === 'unsupported'
            ? '이 항공편은 실시간 보안검색 소요시간을 제공하지 않아요.'
            : '최근 보안검색 소요시간을 확인할 수 없어요.'}
        </p>
      )}
      {result.smart_pass && (
        <p className="field-help">
          스마트패스 등록을 완료했다면 출국장 전용라인을 이용할 수 있어요.
          전용라인의 별도 대기시간은 제공되지 않아 공항 공통 기준으로 계산했어요.
          {' '}<a href="https://www.airport.kr/ap_ko/888/subview.do" target="_blank" rel="noreferrer">스마트패스 전용라인 위치</a>
        </p>
      )}
      <p className="field-help">항공사의 수속·탑승 마감 시각을 확인하고 필요한 시간은 추가 여유시간에 입력하세요.</p>
      {result.transit && <TransitDirections route={result.transit} />}
    </section>
  )
}

export default function DeparturePlan({ flight, search }) {
  const airport = flight?.departure_name
    ? flight.departure_name + ' (' + flight.departure_airport + ')'
    : flight?.departure_airport
  const hasChoices = search?.flights.length > 1
  const canCalculate = flight?.scheduled_departure && search?.departure_date && !flight.status?.includes('결항')

  return (
    <div className="departure-plan">
      <section className="departure-airport" aria-labelledby="departure-airport-name">
        <span className="icon-wrap"><Icon name="plane" /></span>
        <div>
          <p>가는 공항</p>
          <h2 id="departure-airport-name">
            {flight ? [airport, flight.terminal].filter(Boolean).join(' · ') : hasChoices ? '이용할 항공편을 선택하세요' : '등록된 항공편이 없어요'}
          </h2>
          {flight && (
            <p className="muted">
              {[search.flightNumber, search.departure_date, flight.scheduled_departure].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <a className="button secondary departure-register" href={flight || hasChoices ? '#result' : '#flight'}>
          {flight ? '항공편 정보 보기' : hasChoices ? '항공편 선택하기' : '항공편 등록하기'}
        </a>
      </section>

      {canCalculate ? <DepartureForm flight={flight} departureDate={search.departure_date} /> : (
        flight && <p className="field-help">이 항공편의 출발시간을 계산할 수 없어요.</p>
      )}
    </div>
  )
}

function DepartureForm({ flight, departureDate }) {
  const [transport, setTransport] = useState('car')
  const [manual, setManual] = useState(false)
  const [query, setQuery] = useState('')
  const [origin, setOrigin] = useState(null)
  const [places, setPlaces] = useState([])
  const [placeMessage, setPlaceMessage] = useState('')
  const [finding, setFinding] = useState(false)
  const [locating, setLocating] = useState(false)
  const [travelMinutes, setTravelMinutes] = useState('')
  const [calculating, setCalculating] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const optionsDialog = useRef(null)

  function updateQuery(value) {
    setQuery(value)
    setOrigin(null)
    setPlaces([])
    setPlaceMessage('')
    setResult(null)
  }

  async function findPlaces() {
    if (query.trim().length < 2) {
      setPlaceMessage('장소나 주소를 두 글자 이상 입력하세요.')
      return
    }
    setFinding(true)
    setPlaces([])
    setOrigin(null)
    setResult(null)
    setPlaceMessage('')
    try {
      const matches = await departureRequest('places?' + new URLSearchParams({ q: query.trim() }))
      setPlaces(matches)
      if (!matches.length) setPlaceMessage('검색 결과가 없어요. 다른 이름이나 주소로 검색하세요.')
    } catch (err) {
      setPlaceMessage(err.message)
    } finally {
      setFinding(false)
    }
  }

  function locate() {
    setPlaceMessage('')
    if (!window.isSecureContext) {
      setPlaceMessage('현재 위치를 사용하려면 Chrome이나 Edge에서 http://localhost:5173 또는 HTTPS 주소로 열어 주세요.')
      return
    }
    if (!navigator.geolocation) {
      setPlaceMessage('이 브라우저에서는 현재 위치를 사용할 수 없어요.')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setQuery('')
      setPlaces([])
      setOrigin({ name: '현재 위치', longitude: coords.longitude, latitude: coords.latitude })
      setResult(null)
      setLocating(false)
    }, (locationError) => {
      setPlaceMessage(locationError.code === 1
        ? '주소창 왼쪽의 사이트 설정에서 위치를 허용하세요. VS Code 미리보기라면 Chrome이나 Edge에서 다시 시도하세요.'
        : '기기에서 위치를 확인하지 못했어요. Windows 위치 서비스를 확인하거나 출발지를 검색하세요.')
      setLocating(false)
    }, { timeout: 12000, maximumAge: 60000 })
  }

  function openOptions(event) {
    event.preventDefault()
    if (!manual && !origin) {
      if (places.length) setPlaceMessage('검색 결과에서 출발지를 선택하세요.')
      else void findPlaces()
      return
    }
    setError('')
    optionsDialog.current.showModal()
  }

  async function calculate(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setCalculating(true)
    setError('')
    setResult(null)
    try {
      const plan = await departureRequest('plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          departure_date: departureDate,
          scheduled_departure: flight.scheduled_departure,
          airport: flight.departure_airport,
          terminal: ['T1', 'T2'].includes(flight.terminal) ? flight.terminal : null,
          flight_type: flight.flight_type ?? null,
          transport,
          origin: manual ? null : origin,
          travel_minutes: manual ? Number(travelMinutes) : null,
          checked_bag: form.has('bag'),
          online_check_in: form.has('check-in'),
          smart_pass: form.has('smart-pass'),
          tasks: form.getAll('task'),
          extra_minutes: Number(form.get('extra')),
        }),
      })
      setResult(plan)
      optionsDialog.current.close()
    } catch (err) {
      setError(err.message)
    } finally {
      setCalculating(false)
    }
  }

  return (
    <Panel title="공항까지 어떻게 가나요?">
      <form className="departure-form" onSubmit={openOptions} onChange={() => setResult(null)}>
        <div className="departure-fields">
          {manual ? (
            <label>공항까지 걸리는 시간 (분)
              <input type="number" min="1" max="1440" required value={travelMinutes} onChange={(event) => setTravelMinutes(event.target.value)} />
            </label>
          ) : (
            <div className="departure-place">
              <ClearableInput
                label="출발지"
                value={query || origin?.name || ''}
                disabled={finding || locating}
                maxLength={100}
                placeholder="장소 또는 주소 검색"
                onChange={(event) => updateQuery(event.target.value)}
                onClear={() => updateQuery('')}
              />
              <div className="departure-actions">
                <button className="button secondary" type="button" disabled={finding || locating} onClick={findPlaces}>출발지 검색</button>
                <button className="button secondary" type="button" disabled={finding || locating} onClick={locate}>
                  {locating ? '현재 위치 확인 중…' : '현재 위치 사용'}
                </button>
              </div>
              {finding && <p className="field-help" role="status">출발지를 확인하고 있어요.</p>}
              {placeMessage && <p className="field-help" role="status">{placeMessage}</p>}
              {origin && <p className="field-help" role="status">선택한 출발지 · {origin.name}{origin.address && ' · ' + origin.address}</p>}
              {places.length > 0 && (
                <ul className="departure-matches" aria-label="출발지 검색 결과">
                  {places.map((place) => (
                    <li key={[place.name, place.longitude, place.latitude].join(':')}>
                      <button className="button secondary" type="button" onClick={() => { setOrigin(place); setPlaces([]) }}>
                        <strong>{place.name}</strong><span>{place.address}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <label>
            이동수단
            <select value={transport} onChange={(event) => {
              setTransport(event.target.value)
              setManual(false)
              setTravelMinutes('')
            }}>
              <option value="car">자가용</option>
              <option value="transit">대중교통</option>
              <option value="taxi">택시</option>
            </select>
          </label>
        </div>
        <label className="option"><input type="checkbox" checked={manual} onChange={(event) => setManual(event.target.checked)} /> 이동 시간 직접 입력</label>

        <button className="button" type="submit" disabled={finding || locating} aria-haspopup="dialog">다음</button>
      </form>
      <dialog className="departure-dialog" ref={optionsDialog} aria-labelledby="departure-dialog-title" onCancel={(event) => {
        if (calculating) event.preventDefault()
      }}>
        <header className="departure-dialog-header">
          <span className="icon-wrap"><Icon name="clock" /></span>
          <div>
            <h2 id="departure-dialog-title" tabIndex={-1} autoFocus>공항에서 보낼 시간 설정</h2>
            <p>예정된 일과 여유시간을 선택하면 권장 출발시간에 반영돼요.</p>
          </div>
        </header>
        <form onSubmit={calculate}>
          <fieldset className="departure-options-content" disabled={calculating}>
            <fieldset className="departure-option-group">
              <legend>탑승 준비</legend>
              <label className="option">
                <input type="checkbox" name="bag" />
                <span>위탁 수하물 있음</span>
                <span className="departure-option-detail">+15분</span>
              </label>
              <label className="option">
                <input type="checkbox" name="check-in" />
                <span>온라인 체크인 완료</span>
                <span className="departure-option-detail">현장 체크인 15분 제외</span>
              </label>
              {flight.departure_airport === 'ICN' && (
                <label className="option">
                  <input type="checkbox" name="smart-pass" />
                  <span>스마트패스에 탑승권 등록 완료</span>
                  <span className="departure-option-detail">전용라인 안내</span>
                </label>
              )}
            </fieldset>
            <fieldset className="departure-option-group">
              <legend>공항에서 할 일</legend>
              <div className="airport-tasks">
                {airportTasks.map(({ value, label, minutes }) => (
                  <label className="option" key={value}>
                    <input type="checkbox" name="task" value={value} />
                    <span>{label}</span>
                    <span className="departure-option-detail">+{minutes}분</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="departure-extra">
              <span>추가 여유시간 (분)</span>
              <input name="extra" type="number" min="0" max="360" placeholder="0" />
            </label>
          </fieldset>
          {error && <p className="field-help" role="alert">{error}</p>}
          <div className="departure-dialog-actions">
            <button className="button secondary" type="button" disabled={calculating} onClick={() => optionsDialog.current.close()}>이전</button>
            <button className="button" type="submit" disabled={calculating}>
              {calculating ? '계산 중…' : '권장 출발시간 계산'}
            </button>
          </div>
        </form>
      </dialog>
      {result && <DepartureResult result={result} />}
    </Panel>
  )
}
