import { useState } from 'react'
import Panel from '../components/Panel.jsx'
import './FlightSearch.css'

const methods = [
  { id: 'number', label: '편명으로 찾기' },
  { id: 'ticket', label: '전자 항공권으로 찾기' },
]

export default function FlightSearch({ title = '조회 정보' }) {
  const [method, setMethod] = useState('number')

  return (
    <div className="flight-search">
      <Panel title={title}>
        <fieldset className="flight-method">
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
        <div className="flight-query">
          <div hidden={method !== 'number'}>
            <div className="flight-fields">
              <label>
                항공편명
                <input aria-describedby="flight-number-help" autoCapitalize="characters" spellCheck={false} />
              </label>
              <label>출발일<input type="date" /></label>
            </div>
            <p className="field-help" id="flight-number-help">편명은 예약 내역이나 항공권에서 확인할 수 있어요.</p>
          </div>
          <div hidden={method !== 'ticket'}>
            <div className="upload">
              <label>
                항공권 파일 선택
                <input type="file" accept="image/*,.pdf" aria-describedby="ticket-file-help" />
              </label>
              <p className="field-help" id="ticket-file-help">이미지 또는 PDF를 선택할 수 있어요. 파일은 전송되지 않아요.</p>
            </div>
          </div>
          <div className="flight-search-actions">
            <button className="button" type="button" disabled>항공편 조회</button>
            <p className="field-help">조회 서비스 준비 중</p>
          </div>
        </div>
      </Panel>
    </div>
  )
}
