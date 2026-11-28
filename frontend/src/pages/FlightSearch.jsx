import { useEffect, useRef, useState } from 'react'
import ClearableInput from '../components/ClearableInput.jsx'
import Panel from '../components/Panel.jsx'
import { fetchFlights, flightNumberKey } from '../flightApi.js'
import './FlightSearch.css'

const methods = [
  { id: 'number', label: '편명으로 찾기' },
  { id: 'ticket', label: '전자 항공권으로 찾기' },
]

export default function FlightSearch({ title = '조회 정보', onResult }) {
  const [method, setMethod] = useState('number')
  const [number, setNumber] = useState('')
  const [date, setDate] = useState('')
  const [reading, setReading] = useState(false)
  const [ticketDetails, setTicketDetails] = useState(null)
  const [ticketNotice, setTicketNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(null)

  useEffect(() => () => pending.current?.abort(), [])

  async function recognizeTicket(ticket) {
    setNumber('')
    setDate('')
    setError('')
    setTicketDetails(null)
    setTicketNotice('')
    if (!ticket) return
    setReading(true)
    try {
      const { readTicket, MAX_TICKET_BYTES } = await import('./ticketReader.js')
      if (ticket.size > MAX_TICKET_BYTES) {
        setError('15MB 이하의 항공권 파일을 선택하세요.')
        return
      }
      const details = await readTicket(ticket)
      setTicketDetails(details)
      setNumber(details.number)
      setDate(details.date)
      const message = details.number && details.date
        ? '항공편명과 출발일이 맞는지 확인한 뒤 조회하세요.'
        : '인식되지 않았거나 여러 후보가 있는 항목은 직접 입력하세요.'
      setTicketNotice(details.pageLimitReached ? 'PDF의 처음 5페이지만 확인했어요. ' + message : message)
    } catch {
      setError('항공권을 읽지 못했어요. 다른 파일을 선택하거나 항공편명과 출발일을 직접 입력하세요.')
    } finally {
      setReading(false)
    }
  }

  async function search(event) {
    event.preventDefault()
    if (pending.current || reading) return

    const fields = new FormData(event.currentTarget)
    const flightNumber = fields.get('flight_number').replace(/\s+/g, '').toUpperCase()
    const parts = /^([A-Z0-9]{2})(\d{1,4})([A-Z]?)$/.exec(flightNumber)
    if (!parts) {
      setError('항공권에 적힌 항공편명을 확인해 주세요.')
      return
    }

    const controller = new AbortController()
    pending.current = controller
    setLoading(true)
    setError('')
    const departureDate = fields.get('departure_date')
    const [, airline, digits, suffix] = parts
    const airportNumber = airline + String(Number(digits)).padStart(3, '0') + suffix

    try {
      let lookup = await fetchFlights(flightNumber, departureDate, controller.signal)
      if (lookup.data?.flights.length === 0 && airportNumber !== flightNumber) {
        lookup = await fetchFlights(airportNumber, departureDate, controller.signal)
      }
      if (controller.signal.aborted) return
      if (!lookup.data) {
        setError(lookup.status === 422
          ? '항공편명과 출발일을 확인해 주세요.'
          : '항공편 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.')
        return
      }
      const ticketMatches = method === 'ticket' && lookup.data.flights.length === 1 && ticketDetails?.date === departureDate
        && flightNumberKey(flightNumber) === flightNumberKey(ticketDetails.number)
      onResult({
        ...lookup.data,
        flightNumber,
        ticket: method === 'ticket' ? { seat: ticketMatches ? ticketDetails.seat : '' } : undefined,
      })
      window.location.hash = 'result'
    } catch (error) {
      if (error.name !== 'AbortError') setError('항공편 조회 서버에 연결하지 못했어요.')
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  return (
    <div className="flight-search">
      <Panel title={title}>
        <form onSubmit={search} aria-busy={loading || reading}>
          <fieldset className="flight-method" disabled={loading || reading}>
            <legend>조회 방법</legend>
            <div className="method-options">
              {methods.map(({ id, label }) => (
                <label className="option method-option" key={id}>
                  <input
                    type="radio"
                    name="flight-method"
                    value={id}
                    checked={method === id}
                    onChange={() => setMethod(id)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className={method === 'ticket' ? 'flight-query flight-query-ticket' : 'flight-query'}>
            <div hidden={method !== 'ticket'}>
              <div className="upload">
                <label>
                  항공권 파일 선택
                  <input type="file" accept="image/*,.pdf" disabled={reading || loading} aria-describedby="ticket-file-help" onChange={(event) => {
                    const file = event.target.files[0]
                    if (file) void recognizeTicket(file)
                  }} />
                </label>
                <p className="field-help" id="ticket-file-help">이미지 또는 PDF · 최대 15MB · 파일은 브라우저에서 처리돼요.</p>
                <p className="field-help" role="status">{reading
                  ? '항공권에서 항공편명, 출발일, 좌석 번호를 읽는 중이에요.'
                  : ticketNotice || '파일을 선택하면 항공편명, 출발일, 좌석 번호를 자동으로 읽어요.'}
                  {ticketDetails?.seat && <> 항공권에서 읽은 좌석 · <strong>{ticketDetails.seat}</strong></>}
                </p>
              </div>
            </div>
            <div>
              <div className="flight-fields">
                <ClearableInput
                  label="항공편명"
                  name="flight_number"
                  value={number}
                  onChange={(event) => setNumber(event.target.value)}
                  onClear={() => {
                    setNumber('')
                    setError('')
                  }}
                  disabled={loading || reading}
                  required
                  maxLength={16}
                  aria-describedby="flight-number-help"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                <label>출발일<input name="departure_date" type="date" required disabled={reading || loading} value={date} onChange={(event) => setDate(event.target.value)} /></label>
              </div>
              <p className="field-help" id="flight-number-help">{method === 'ticket'
                ? '자동으로 채워진 값을 확인하고, 비어 있거나 잘못 읽힌 항목을 수정하세요.'
                : '예약 내역이나 항공권에 표시된 편명을 그대로 입력하세요.'}</p>
            </div>
            <div className="flight-search-actions">
              <button className="button" type="submit" disabled={loading || reading}>
                {loading ? '조회 중…' : '항공편 조회'}
              </button>
            </div>
          </div>
          {error && <p className="flight-error" role="alert">{error}</p>}
        </form>
      </Panel>
    </div>
  )
}
