import Icon from './Icon.jsx'
import { tools } from '../navigation.js'
import './TravelSection.css'

const shortLabels = { flight: '항공편', departure: '출발시간' }

export default function TravelSection({ title, active, step, description, children }) {
  const isGuided = step !== undefined

  return (
    <section className="registration-hero" aria-labelledby="travel-title">
      <h1 id="travel-title">{title}</h1>
      <div className={active ? 'registration-desk' : 'registration-desk account-desk'}>
        {active && <nav className="registration-nav" aria-label={isGuided ? '여행 준비 단계' : '여행 준비 메뉴'}>
          {tools.map(({ id, icon, title: label }) => (
            <a
              key={id}
              href={id === 'flight' && !isGuided ? '#home' : '#' + id}
              aria-label={label}
              aria-current={id === active ? (isGuided ? 'step' : 'page') : undefined}
            >
              <Icon name={icon} size={20} />
              {shortLabels[id] ? (
                <>
                  <span className="registration-nav-full">{label}</span>
                  <span className="registration-nav-short">{shortLabels[id]}</span>
                </>
              ) : <span>{label}</span>}
            </a>
          ))}
        </nav>}
        <div className="travel-content">
          {isGuided && <p className="travel-step">여행 준비 {step + 1} / {tools.length}</p>}
          {description && <p className="travel-description">{description}</p>}
          {children}
        </div>
      </div>
    </section>
  )
}
