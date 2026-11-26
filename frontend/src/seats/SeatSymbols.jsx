import { hasSeatRestriction, hasSeatTrait } from '../../../viewer/seatTraits.js'

const seatSymbols = [
  { key: 'pet_designated', label: '반려동물 지정 좌석', matches: hasSeatRestriction,
    graphic: <><path d="M8 9c2.5 0 5 2.6 5 4.2 0 2.6-3.1 1.4-5 .8-1.9.6-5 1.8-5-.8C3 11.6 5.5 9 8 9Z" /><ellipse cx="2.8" cy="7.5" rx="1.5" ry="2" /><ellipse cx="6" cy="4.3" rx="1.5" ry="2" /><ellipse cx="10" cy="4.3" rx="1.5" ry="2" /><ellipse cx="13.2" cy="7.5" rx="1.5" ry="2" /></> },
  { key: 'disabled_designated', label: '장애인 지정 좌석', matches: hasSeatRestriction,
    graphic: <><circle cx="7" cy="2.5" r="1.5" /><path d="M7 5v4h4l2 4h2M7 6h4M5 7.5a4 4 0 1 0 5 5" className="seat-symbol-line" /></> },
  { key: 'extra_legroom', label: '엑스트라 레그룸', matches: hasSeatTrait,
    graphic: <path d="M3 13 13 3M8 3h5v5M3 8v5h5" className="seat-symbol-line" /> },
  { key: 'front_preferred', label: '프론트 존', matches: hasSeatTrait,
    graphic: <path d="m3 8 5-5 5 5M3 13l5-5 5 5" className="seat-symbol-line" /> },
  { key: 'bassinet', label: '요람 앞 좌석', matches: hasSeatTrait,
    graphic: <path d="M2 8h12v2a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V8Zm1 0V3h2a4 4 0 0 1 4 4v1" className="seat-symbol-line" /> },
]

function SeatSymbol({ symbol }) {
  return <svg className="seat-symbol" data-symbol={symbol.key}
    viewBox="0 0 16 16" aria-hidden="true">{symbol.graphic}</svg>
}

export function SeatSymbolList({ seat }) {
  const symbols = seatSymbols.filter(({ key, matches }) => matches(seat, key))
  return symbols.length > 0 && <span className="cabin-seat-symbols">
    {symbols.map((symbol) => <SeatSymbol key={symbol.key} symbol={symbol} />)}
  </span>
}

export function SeatSymbolLegend() {
  return seatSymbols.map((symbol) => (
    <span className="cabin-legend-icon" key={symbol.key}><SeatSymbol symbol={symbol} />{symbol.label}</span>
  ))
}
