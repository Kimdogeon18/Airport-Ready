import Panel from '../components/Panel.jsx'

export default function AirportIndoorMap({ airport, facility, flight }) {
  const facilities = facility === 'facilities'
  const exchangeOffices = facilities && airport.exchangeOffices

  return (
    <Panel title={facilities ? '인천공항 편의시설 지도' : '인천공항 탑승구 지도'}>
      {exchangeOffices && (
        <div className="airport-exchange">
          <h3>보안검색 전 이용할 수 있는 환전소</h3>
          <ul>
            {exchangeOffices.map(({ name, location }) => (
              <li key={name}><strong>{name}</strong><p className="muted">{location}</p></li>
            ))}
          </ul>
        </div>
      )}
      <p className="muted">
        {facilities
          ? '지도에서 약국이나 화장실 등 필요한 시설을 검색하세요.'
          : '지도에서 탑승구 번호를 검색해 위치를 확인하세요.'}
        {!flight.terminal && ' 지도에서 이용할 터미널을 선택하세요.'}
      </p>
      <iframe
        className="airport-indoor-map"
        src={airport.indoorMap}
        title={facilities ? '인천공항 공식 편의시설 검색 지도' : '인천공항 공식 탑승구 검색 지도'}
        allowFullScreen
      />
      <div className="actions">
        <a className="button secondary" href={airport.indoorMap} target="_blank" rel="noreferrer">
          공식 지도 새 탭에서 열기 <span aria-hidden="true">↗</span>
        </a>
        <a className="button secondary" href={airport[facility]} target="_blank" rel="noreferrer">
          {facilities ? '시설 운영시간 보기' : '공식 탑승구 안내'} <span aria-hidden="true">↗</span>
        </a>
      </div>
    </Panel>
  )
}
