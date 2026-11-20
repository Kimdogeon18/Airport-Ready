import { useEffect, useRef, useState } from 'react'
import { useAuth } from './auth/useAuth.js'
import Icon from './components/Icon.jsx'
import Home from './pages/Home.jsx'
import { TripStepLinks } from './components/TripSteps.jsx'
import TravelSection from './components/TravelSection.jsx'
import { tools } from './navigation.js'
import FlightSearch from './pages/FlightSearch.jsx'
import FlightResult from './pages/FlightResult.jsx'
import SeatGuide from './pages/SeatGuide.jsx'
import DeparturePlan from './pages/DeparturePlan.jsx'
import AlertSettings from './pages/AlertSettings.jsx'
import AlertInbox from './pages/AlertInbox.jsx'
import AirportGuide from './pages/AirportGuide.jsx'
import AirportFacility from './pages/AirportFacility.jsx'
import { airportSections } from './pages/airportSections.js'
import Login from './pages/Login.jsx'
import { flightKey, readTrip, writeTrip } from './tripSession.js'
import './App.css'

const pages = {
  flight: { title: '항공편 조회', Screen: FlightSearch },
  result: { title: '항공편 조회 결과', Screen: FlightResult },
  seats: { title: '맞춤 좌석 추천', Screen: SeatGuide },
  departure: { title: '공항 출발시간 안내', description: '항공편에 맞춰 공항까지의 이동을 준비하세요.', Screen: DeparturePlan },
  alerts: { title: '여행 알림 설정', Screen: AlertSettings },
  inbox: { title: '받은 알림', Screen: AlertInbox },
  airport: { title: '공항 안내', Screen: AirportGuide },
  ...Object.fromEntries(airportSections.map(({ id, title, description }) => [
    'airport/' + id,
    { title, description, Screen: AirportFacility, tab: 'airport', facility: id },
  ])),
}

function readPage() {
  const path = window.location.hash.slice(1).split('?')[0].replace(/^\/+|\/+$/g, '')
  if (path === 'login' || Object.hasOwn(pages, path)) return path
  return path.startsWith('airport/') ? 'airport' : 'home'
}

export default function App() {
  const { user } = useAuth()
  const [page, setPage] = useState(readPage)
  const [trip, setTrip] = useState(readTrip)
  const { flightSearch, selectedFlightIndex, departurePlan } = trip
  const main = useRef(null)
  const previousPage = useRef(page)

  useEffect(() => { writeTrip(trip) }, [trip])

  useEffect(() => {
    function navigate() {
      if (window.location.hash === '#main-content') return
      setPage(readPage())
    }

    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useEffect(() => {
    if (previousPage.current === page) return
    previousPage.current = page
    main.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [page])

  const current = pages[page]
  const active = current?.tab ?? ({ result: 'flight', inbox: 'alerts' }[page] || page)
  const step = tools.findIndex(({ id }) => id === active)
  const Screen = current?.Screen
  const selectedFlight = flightSearch?.flights[selectedFlightIndex]
  const selectedFlightKey = flightKey(selectedFlight, flightSearch?.departure_date)
  const recommendedLeaveAt = departurePlan?.key === selectedFlightKey ? departurePlan.leaveAt : null

  function saveFlightSearch(search) {
    setTrip((previous) => ({
      ...previous,
      flightSearch: search,
      selectedFlightIndex: search.flights.length === 1 ? 0 : null,
    }))
  }

  function selectFlight(index) {
    setTrip((previous) => ({ ...previous, selectedFlightIndex: index }))
    window.location.hash = tools[1].id
  }

  function updateSelectedFlight(original, latest) {
    setTrip((previous) => {
      const { flightSearch: search, selectedFlightIndex: index } = previous
      if (search?.flights[index] !== original) return previous
      const flights = search.flights.map((flight, position) => position === index ? latest : flight)
      return { ...previous, flightSearch: { ...search, flights } }
    })
  }

  function saveDeparturePlan(plan) {
    setTrip((previous) => ({
      ...previous,
      departurePlan: { key: selectedFlightKey, leaveAt: plan.leave_at },
    }))
  }

  const pageProps = {
    flight: { onResult: saveFlightSearch },
    result: { onSelect: selectFlight },
    seats: { onFlightUpdate: updateSelectedFlight },
    departure: { onCalculated: saveDeparturePlan },
    alerts: { recommendedLeaveAt },
  }

  return (
    <>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          main.current?.focus()
        }}
      >
        본문 바로가기
      </a>
      <header className="header">
        <div className="shell header-inner">
          <a className="brand" href="#home" aria-label="Airport Ready 홈">
            <span><Icon name="plane" size={19} /></span>
            Airport Ready
          </a>
          <a className="login" href="#login" aria-current={page === 'login' ? 'page' : undefined}>
            {user ? '내 계정' : '로그인'}
          </a>
        </div>
      </header>
      <div className="shell workspace travel-workspace">
        <main className="main" id="main-content" tabIndex={-1} ref={main} key={page}>
          {page === 'login' ? <Login /> : current ? (
            <TravelSection
              title={current.title}
              active={step >= 0 ? active : undefined}
              step={step >= 0 ? step : undefined}
              description={current.description}
            >
              <Screen
                key={page === 'seats' ? selectedFlightKey : undefined}
                flight={selectedFlight}
                search={flightSearch}
                facility={current.facility}
                {...pageProps[page]}
              />
              {step >= 0 && <TripStepLinks current={step} />}
            </TravelSection>
          ) : <Home onResult={saveFlightSearch} />}
        </main>
      </div>
      <footer className="shell footer">
        <strong>Airport Ready</strong>
      </footer>
    </>
  )
}
