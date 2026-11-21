import Icon from '../components/Icon.jsx'

// These durations match the calculation in backend/app/departure.py.
const airportTaskGroups = [
  { label: '보안검색 전', tasks: [{ value: 'exchange', label: '환전', minutes: 15 }] },
  { label: '보안검색 후', tasks: [
    { value: 'meal', label: '식사', minutes: 45 },
    { value: 'shopping', label: '면세점', minutes: 20 },
    { value: 'lounge', label: '라운지', minutes: 30 },
  ] },
]

export default function DepartureOptions({ dialogRef, showSmartPass, calculating, error, onChange, onSubmit }) {
  return (
    <dialog className="departure-dialog" ref={dialogRef} aria-labelledby="departure-dialog-title" onCancel={(event) => {
      if (calculating) event.preventDefault()
    }}>
      <header className="departure-dialog-header">
        <span className="icon-wrap"><Icon name="clock" /></span>
        <div>
          <h2 id="departure-dialog-title" tabIndex={-1} autoFocus>공항에서 보낼 시간 설정</h2>
          <p>보안검색 전후로 할 일을 고르면 탑승구까지 걸리는 시간도 함께 고려해요.</p>
        </div>
      </header>
      <form onSubmit={onSubmit} onChange={onChange}>
        <fieldset className="departure-options-content" disabled={calculating}>
          <fieldset className="departure-option-group">
            <legend>탑승 준비</legend>
            <label className="option">
              <input type="checkbox" name="bag" />
              <span>위탁 수하물 있음</span>
              <span className="departure-option-detail">약 15분 소요</span>
            </label>
            <label className="option">
              <input type="checkbox" name="check-in" />
              <span>온라인 체크인 완료</span>
              <span className="departure-option-detail">현장 체크인 생략</span>
            </label>
            {showSmartPass && (
              <label className="option">
                <input type="checkbox" name="smart-pass" />
                <span>스마트패스에 탑승권 등록 완료</span>
                <span className="departure-option-detail">전용라인 안내</span>
              </label>
            )}
          </fieldset>
          {airportTaskGroups.map(({ label, tasks }) => (
            <fieldset className="departure-option-group" key={label}>
              <legend>{label}</legend>
              <div className="airport-tasks">
                {tasks.map(({ value, label: taskLabel, minutes }) => (
                  <label className="option" key={value}>
                    <input type="checkbox" name="task" value={value} />
                    <span>{taskLabel}</span>
                    <span className="departure-option-detail">{minutes}분</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <label className="departure-extra">
            <span>추가 여유시간 (분)</span>
            <input name="extra" type="number" min="0" max="360" placeholder="0" />
          </label>
        </fieldset>
        {error && <p className="field-help" role="alert">{error}</p>}
        <div className="departure-dialog-actions">
          <button className="button secondary" type="button" disabled={calculating} onClick={() => dialogRef.current.close()}>이전</button>
          <button className="button" type="submit" disabled={calculating}>
            {calculating ? '계산 중…' : '권장 출발시간 계산'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
