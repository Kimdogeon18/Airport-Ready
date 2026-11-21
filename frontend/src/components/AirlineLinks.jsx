import Icon from './Icon.jsx'
import { airlines } from '../airlines.js'
import './AirlineLinks.css'

export default function AirlineLinks() {
  return (
    <section className="airline-links" aria-labelledby="airline-links-title">
      <h2 id="airline-links-title">항공사 바로가기</h2>
      <ul className="airline-grid">
        {airlines.map(({ name, href, image }) => (
          <li key={name}>
            <a className="airline-card" href={href} aria-label={name + ' 공식 홈페이지'}>
              <span className="airline-card-logo">
                <img src={import.meta.env.BASE_URL + 'airlines/' + image} alt="" loading="lazy" />
              </span>
              <span className="airline-card-caption">
                <strong>{name}</strong>
                <span>공식 홈페이지 <Icon name="arrow" size={16} /></span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
