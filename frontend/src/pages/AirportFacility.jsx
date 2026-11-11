import Panel from '../components/Panel.jsx'

export default function AirportFacility() {
  return (
    <Panel title="등록된 항공편이 없어요">
      <p className="muted">출발 공항과 터미널을 확인하려면 항공편을 먼저 등록하세요.</p>
      <div className="actions">
        <a className="button" href="#flight">항공편 등록하기</a>
        <a className="button secondary" href="#airport">공항 안내로 돌아가기</a>
      </div>
    </Panel>
  )
}
