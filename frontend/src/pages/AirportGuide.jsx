import Icon from '../components/Icon.jsx'
import Panel from '../components/Panel.jsx'
import AirportTrip from './AirportTrip.jsx'
import { airportAssignments } from './airportDirectory.js'
import { airportSections } from './airportSections.js'
import './AirportGuide.css'

export default function AirportGuide({ flight, search }) {
  const assignments = airportAssignments(flight)
  return (
    <>
      <AirportTrip flight={flight} search={search} />

      <Panel title="공항에서 확인할 곳">
        <ul className="airport-guide-grid">
          {airportSections.map(({ id, title, description }) => (
            <li key={id}>
              <a className="airport-guide-item" href={'#airport/' + id}>
                <div>
                  <h3>{title}</h3>
                  {assignments[id] && <strong>{assignments[id]}</strong>}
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
