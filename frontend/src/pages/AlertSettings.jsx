import Panel from '../components/Panel.jsx'

const alerts = [
  '온라인 체크인',
  '공항으로 출발할 시간',
  '좌석 추천',
  '항공편 변경',
]

export default function AlertSettings() {
  return (
    <Panel title="받을 알림">
      {alerts.map((label) => (
        <label className="option setting" key={label}>
          {label}<input type="checkbox" />
        </label>
      ))}
      <div className="actions">
        <a className="button secondary" href="#inbox">받은 알림 보기</a>
      </div>
      <p className="field-help alert-note">알림 설정 저장은 준비 중이에요.</p>
    </Panel>
  )
}
