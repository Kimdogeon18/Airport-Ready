// Published carrier guidance, checked 2026-11-26. This is separate from the flight's live check_in.
const trinityGuide = 'https://www.trinityairways.com/app/serviceInfo/airportCounter'
const busanGuide = 'https://www.airbusan.com/content/common/service/airport/procedures'
const koreanAirGuide = 'https://www.koreanair.com/contents/plan-your-travel/check-in/counter-check-in/airport-counter'

export function publishedCounter(flight, flightType) {
  const airport = flight.departure_airport
  if (!['GMP', 'PUS', 'CJU'].includes(airport)) return null
  const number = String(flight.operating_flight || flight.flight_number || '').trim().toUpperCase()
  const carrier = number.slice(0, 2)
  if (carrier === 'KE') return { name: '대한항공', url: koreanAirGuide }
  if (carrier === 'BX') return {
    name: '에어부산', url: busanGuide,
    zone: airport === 'PUS' && flightType === 'international' ? 'D구역' : null,
  }
  if (carrier !== 'TW') return null

  const guide = { name: '트리니티항공', url: trinityGuide }
  if (airport === 'CJU') return guide
  guide.url = trinityGuide + '?airportCode=' + airport
  if (airport === 'PUS') guide.url += '&deptAirport=PUS'
  if (flightType === 'domestic') guide.zone = airport === 'GMP' ? '46~51번' : 'B16~B19'
  if (flightType === 'international') guide.zone = airport === 'GMP' ? 'C9~C14' : 'D구역 · 편별 세부 번호는 항공사 안내에서 확인'
  return guide
}
