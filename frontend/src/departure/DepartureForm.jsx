import { useEffect, useRef, useState } from 'react'
import ClearableInput from '../components/ClearableInput.jsx'
import Panel from '../components/Panel.jsx'
import DepartureOptions from './DepartureOptions.jsx'
import DepartureResult from './DepartureResult.jsx'
import { departureRequest } from './departureApi.js'

export default function DepartureForm({ flight, departureTerminal, departureDate, onCalculated }) {
  const [transport, setTransport] = useState('car')
  const [manual, setManual] = useState(false)
  const [query, setQuery] = useState('')
  const [origin, setOrigin] = useState(null)
  const [places, setPlaces] = useState([])
  const [placeMessage, setPlaceMessage] = useState('')
  const [finding, setFinding] = useState(false)
  const [locating, setLocating] = useState(false)
  const [travelMinutes, setTravelMinutes] = useState('')
  const [chosenTerminal, setChosenTerminal] = useState('')
  const [calculating, setCalculating] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const optionsDialog = useRef(null)
  const calculation = useRef(null)
  const isIncheon = flight.departure_airport === 'ICN'
  const terminal = departureTerminal || chosenTerminal || null

  useEffect(() => () => calculation.current?.abort(), [])

  function clearResult() {
    setResult(null)
    onCalculated?.(null)
  }

  function updateQuery(value) {
    setQuery(value)
    setOrigin(null)
    setPlaces([])
    setPlaceMessage('')
  }

  async function findPlaces() {
    if (query.trim().length < 2) {
      setPlaceMessage('장소나 주소를 두 글자 이상 입력하세요.')
      return
    }
    setFinding(true)
    setPlaces([])
    setOrigin(null)
    clearResult()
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
      clearResult()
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
    if (calculation.current) return
    const form = new FormData(event.currentTarget)
    const controller = new AbortController()
    calculation.current = controller
    setCalculating(true)
    setError('')
    clearResult()
    try {
      const plan = await departureRequest('plan', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          departure_date: departureDate,
          scheduled_departure: flight.scheduled_departure,
          flight_number: flight.flight_number,
          operating_flight: flight.operating_flight || '',
          airport: flight.departure_airport,
          arrival_airport: /^[A-Z]{3}$/.test(flight.arrival_airport) ? flight.arrival_airport : null,
          terminal,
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
      if (controller.signal.aborted) return
      if (!plan.counter_window) {
        throw new Error('최신 공항 도착 기준을 불러오지 못했어요. 백엔드를 다시 실행한 뒤 계산해 주세요.')
      }
      setResult(plan)
      onCalculated?.(plan)
      optionsDialog.current.close()
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message)
    } finally {
      calculation.current = null
      if (!controller.signal.aborted) setCalculating(false)
    }
  }

  return (
    <Panel title="공항까지 어떻게 가나요?">
      <form className="departure-form" onSubmit={openOptions} onChange={clearResult}>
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
                onClear={() => {
                  updateQuery('')
                  clearResult()
                }}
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
                      <button className="button secondary" type="button" onClick={() => {
                        setOrigin(place)
                        setPlaces([])
                        clearResult()
                      }}>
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
        {isIncheon && !departureTerminal && (
          <div className="departure-terminal">
            <label>
              인천공항 출발 터미널{manual && ' (선택)'}
              <select value={chosenTerminal} required={!manual} aria-describedby="departure-terminal-help"
                onChange={(event) => setChosenTerminal(event.target.value)}>
                <option value="">터미널 선택</option>
                <option value="T1">제1여객터미널 (T1)</option>
                <option value="T2">제2여객터미널 (T2)</option>
              </select>
            </label>
            <p className="field-help" id="departure-terminal-help">
              항공권의 출발 터미널을 선택해 주세요.{' '}
              <a href="https://www.airport.kr/ap_ko/869/subview.do" target="_blank" rel="noreferrer">인천공항 출발편 확인</a>
            </p>
          </div>
        )}
        <label className="option"><input type="checkbox" checked={manual} onChange={(event) => setManual(event.target.checked)} /> 이동 시간 직접 입력</label>

        <button className="button" type="submit" disabled={finding || locating} aria-haspopup="dialog">다음</button>
      </form>
      <DepartureOptions
        dialogRef={optionsDialog}
        showSmartPass={isIncheon}
        calculating={calculating}
        error={error}
        onChange={clearResult}
        onSubmit={calculate}
      />
      {result && <DepartureResult result={result} />}
    </Panel>
  )
}
