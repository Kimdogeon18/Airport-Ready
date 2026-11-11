import Panel from '../components/Panel.jsx'

const preferences = ['창가', '통로', '상관없어요']

export default function SeatGuide() {
  return (
    <Panel title="어느 자리가 편하세요?">
      <fieldset className="seat-options">
        <legend>좌석 선호</legend>
        {preferences.map((label) => (
          <label className="option" key={label}>
            <input type="radio" name="seat" /> {label}
          </label>
        ))}
      </fieldset>
      <p className="field-help">항공편에 맞춘 좌석 추천은 준비 중이에요.</p>
    </Panel>
  )
}
