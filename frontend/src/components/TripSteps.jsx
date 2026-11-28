import { tools } from '../navigation.js'
import Icon from './Icon.jsx'
import './TripSteps.css'

export function TripStepLinks({ current }) {
  const previous = tools[current - 1]
  const next = tools[current + 1]

  return (
    <nav className="trip-step-links" aria-label="이전 단계와 다음 단계">
      {previous && <a className="button secondary" href={'#' + previous.id}>이전: {previous.title}</a>}
      <a className="button trip-step-next" href={next ? '#' + next.id : '#home'}>
        {next ? '다음: ' + next.title : '홈으로 돌아가기'}
        <Icon name="arrow" size={17} />
      </a>
    </nav>
  )
}
