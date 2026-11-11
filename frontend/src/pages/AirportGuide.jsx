import Icon from '../components/Icon.jsx'
import Panel from '../components/Panel.jsx'
import { airportSections } from './airportSections.js'
import './AirportGuide.css'

export default function AirportGuide() {
  return (
    <>
      <div className="airport-guide-trip">
        <span className="icon-wrap"><Icon name="plane" /></span>
        <div>
          <h2>출발 공항</h2>
          <p className="muted">항공편을 등록하면 출발 공항과 터미널을 확인할 수 있어요.</p>
        </div>
        <a className="button secondary" href="#flight">항공편 등록하기</a>
      </div>

      <Panel title="공항에서 확인할 곳">
        <ul className="airport-guide-grid">
          {airportSections.map(({ id, title, description }) => (
            <li key={id}>
              <a className="airport-guide-item" href={'#airport/' + id}>
                <div>
                  <h3>{title}</h3>
                  <p className="muted">{description}</p>
                </div>
                <Icon name="arrow" size={18} />
              </a>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
