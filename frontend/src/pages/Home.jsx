import AirlineLinks from '../components/AirlineLinks.jsx'
import TravelSection from '../components/TravelSection.jsx'
import FlightSearch from './FlightSearch.jsx'

export default function Home({ onResult }) {
  return (
    <>
      <TravelSection title="공항 출발 준비" active="flight">
        <FlightSearch title="항공편 등록" onResult={onResult} />
      </TravelSection>
      <AirlineLinks />
    </>
  )
}
