import Panel from './Panel.jsx'

const checkinLinks = {
  KE: 'https://www.koreanair.com/reservation/list',
  TW: 'https://www.trinityairways.com/app/main',
  YP: 'https://www.airpremia.com/a/ko/booking/my-trip',
}

export default function NotificationNotice({ context, flight }) {
  const checkin = context.type === 'checkin' && checkinLinks[flight?.flight_number?.slice(0, 2)]
  return <Panel title={context.title || '알림에서 열었어요'}>
    <p className="travel-alert-body">{context.body}</p>
    <p className="field-help">알림 당시의 안내예요. 아래 항공편 정보와 함께 확인해 주세요.</p>
    {checkin && <a className="button secondary" href={checkin} target="_blank" rel="noreferrer">항공사 체크인·예약 확인</a>}
  </Panel>
}
