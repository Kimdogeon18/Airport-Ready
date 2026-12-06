const minuteLabels = {
  travel: '이동', airport_arrival: '공항 도착 기준',
  airport_time_adjustment: '공항 일정으로 앞당긴 시간', extra: '추가 여유시간',
}
const dateTime = new Intl.DateTimeFormat('ko-KR', {
  month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'Asia/Seoul',
})
const calendarDay = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short', timeZone: 'Asia/Seoul' })
const transitModes = { BUS: '버스', SUBWAY: '지하철·철도', WALKING: '도보' }
const isTransitRide = ({ mode }) => mode === 'BUS' || mode === 'SUBWAY'
const securityFallback = {
  terminal_unknown: '출발 터미널 정보가 없어 기본 추정 시간을 적용했어요.',
  unsupported: '이 노선은 실시간 보안검색 소요시간 제공 대상에서 제외돼 기본 추정 시간을 적용했어요.',
  unavailable: '최근 혼잡도를 확인할 수 없어 기본 추정 시간을 적용했어요.',
}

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

export default function DepartureResult({ result }) {
  const minutes = result.minutes
  const counter = result.counter_window
  const security = result.security
  const hasObservation = security.status === 'ok' && Boolean(security.observed_at)
  const sameDay = hasObservation
    && calendarDay.format(new Date(security.observed_at)) === calendarDay.format(new Date(result.arrive_at))
  const estimates = [
    ['현장 체크인', minutes.check_in],
    ['수하물 위탁', minutes.baggage],
    ['보안검색', minutes.security_estimate],
    ['탑승구까지 이동', minutes.after_security_transit],
  ]
  const plannedTasks = [
    minutes.pre_security_tasks > 0 && `보안검색 전 환전 ${minutes.pre_security_tasks}분`,
    minutes.post_security_tasks > 0 && `보안검색 후 일정 ${minutes.post_security_tasks}분`,
  ].filter(Boolean)

  return (
    <section className="departure-result" aria-label="출발시간 계산 결과" aria-live="polite">
      <dl className="departure-times">
        <div><dt>권장 출발</dt><dd>{dateTime.format(new Date(result.leave_at))}</dd></div>
        <div><dt>권장 공항 도착</dt><dd>{dateTime.format(new Date(result.arrive_at))}</dd></div>
      </dl>
      {result.leave_time_passed && <p role="status">권장 출발 시간이 지났어요. 지금 출발해도 제시간에 도착하기 어려울 수 있어요.</p>}
      <p className="field-help">
        {result.destination_terminal && `인천공항 ${result.destination_terminal} 기준 · `}
        {travelSource(result)} · 한국시간
      </p>
      <p className="field-help">
        항공사 마감과 선택한 공항 일정을 반영한 권장 시각이에요. 미래 교통·혼잡도를 예측한 최적 시각은 아니며, 출발 전에 다시 계산해 주세요.
      </p>
      <dl className="departure-basis">
        <div>
          <dt>{counter.closes_at ? '항공사 체크인 안내' : '공항 도착 기준'}</dt>
          <dd>
            {counter.opens_at ? (
              <>현장 체크인 {dateTime.format(new Date(counter.opens_at))} ~ {dateTime.format(new Date(counter.closes_at))}. 운영 시간의 중간을 기본 도착 기준으로 잡았어요.</>
            ) : counter.closes_at ? (
              <>체크인 마감 {dateTime.format(new Date(counter.closes_at))}. 마감 {minutes.arrival_before_cutoff}분 전을 기본 도착 기준으로 잡았어요.</>
            ) : `카운터 운영 시간 확인이 어려워 항공편 출발 ${minutes.airport_arrival}분 전을 기본 도착 기준으로 잡았어요.`}
            {counter.source && <> <a href={counter.source} target="_blank" rel="noreferrer">공식 카운터 안내</a></>}
          </dd>
        </div>
        <div>
          <dt>보안검색 혼잡도</dt>
          <dd>
            {hasObservation ? (
              <>{security.source === 'incheon' ? security.checkpoint : '신분확인부터 보안검색까지'} 약 {security.minutes}분 · {dateTime.format(new Date(security.observed_at))} 집계.{' '}
                {security.used_for_calculation === false
                  ? `현재 관측값은 참고용이며, 계산에는 기본 계획 시간 ${minutes.security_estimate}분을 적용했어요.`
                  : sameDay ? '현재 대기를 반영했으며 도착 시점에는 달라질 수 있어요.' : '도착일이 달라 현재 관측값을 참고로 사용했어요.'}</>
            ) : securityFallback[security.reason || security.status] || securityFallback.unavailable}
          </dd>
        </div>
        {minutes.security_estimate != null && (
          <div>
            <dt>앱이 추정한 탑승 준비 시간</dt>
            <dd>{estimates.filter(([, value]) => value > 0)
              .map(([label, value]) => `${label} ${value}분`).join(' · ')}
              {' · '}탑승구 도착 목표 출발 {minutes.gate_ready_before_departure}분 전</dd>
          </div>
        )}
      </dl>
      <ul className="departure-breakdown">
        {Object.entries(minuteLabels).filter(([key]) => key === 'travel' || result.minutes[key]).map(([key, label]) => (
          <li key={key}>{label} {result.minutes[key]}분</li>
        ))}
      </ul>
      {plannedTasks.length > 0 && <p className="field-help">{plannedTasks.join(' · ')}</p>}
      <p className="field-help">
        항공편 출발 시각에서 공항 체류 {minutes.airport_total ?? minutes.airport_arrival + minutes.airport_time_adjustment + minutes.extra}분과 이동 {minutes.travel}분을 뺐어요. 공항 체류 시간은 기본 도착 기준과 선택 일정에 필요한 시간 중 더 긴 쪽을 적용해요.
      </p>
      {minutes.counter_opening_shortfall > 0 && (
        <p className="field-help" role="status">
          카운터가 열리자마자 수속해도 탑승 준비 시간이 약 {minutes.counter_opening_shortfall}분 부족할 수 있어요. 공항에서 할 일을 줄이거나 항공사 안내를 확인하세요.
        </p>
      )}
      {result.smart_pass && (
        <p className="field-help">
          스마트패스 등록을 완료했다면 출국장 전용라인을 이용할 수 있어요.
          {' '}<a href="https://www.airport.kr/ap_ko/888/subview.do" target="_blank" rel="noreferrer">스마트패스 전용라인 위치</a>
        </p>
      )}
      <p className="field-help">공항이나 노선별 마감 시각은 예약 내역에서 확인하세요. 탑승 마감 전에 탑승구에 도착해야 해요.</p>
      {result.transit && <TransitDirections route={result.transit} />}
    </section>
  )
}
