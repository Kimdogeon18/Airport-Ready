import Panel from '../components/Panel.jsx'

export default function AlertInbox() {
  return (
    <Panel title="받은 알림이 없어요">
      <a className="button secondary" href="#alerts">알림 설정 보기</a>
    </Panel>
  )
}
