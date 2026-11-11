import Icon from '../components/Icon.jsx'
import Panel from '../components/Panel.jsx'
import './DeparturePlan.css'

const airportTasks = ['식사', '면세점', '환전', '라운지']

export default function DeparturePlan() {
  return (
    <div className="departure-plan">
      <section className="departure-airport" aria-labelledby="departure-airport-name">
        <span className="icon-wrap"><Icon name="plane" /></span>
        <div>
          <p>가는 공항</p>
          <h2 id="departure-airport-name">등록된 항공편이 없어요</h2>
        </div>
        <a className="button secondary departure-register" href="#flight">항공편 등록하기</a>
      </section>

      <Panel title="공항까지 어떻게 가나요?">
        <div className="departure-fields">
          <label>출발지<input /></label>
          <label>
            이동수단
            <select>
              <option>자가용</option>
              <option>대중교통</option>
              <option>택시</option>
            </select>
          </label>
        </div>

        <details className="departure-options">
          <summary>공항에서 보낼 시간 설정</summary>
          <div className="departure-options-content">
            <fieldset>
              <legend>탑승 준비</legend>
              <label className="option"><input type="checkbox" /> 위탁 수하물 있음</label>
              <label className="option"><input type="checkbox" /> 온라인 체크인 완료</label>
            </fieldset>
            <fieldset>
              <legend>공항에서 할 일</legend>
              <div className="airport-tasks">
                {airportTasks.map((task) => (
                  <label className="option" key={task}><input type="checkbox" /> {task}</label>
                ))}
              </div>
            </fieldset>
            <label>추가 여유시간 (분)<input type="number" min="0" /></label>
          </div>
        </details>
        <p className="field-help departure-note">출발시간 계산 기능은 준비 중이에요.</p>
      </Panel>
    </div>
  )
}
