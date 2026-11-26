import { Fragment, useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { PARTY_PREFERENCES, partySeatMatches } from '../../../viewer/party.js'
import { CABIN_LABELS, RESTRICTIONS, hasSeatRestriction, hasSeatTrait } from '../../../viewer/seatTraits.js'
import './SeatMap.css'

const facilityNames = {
  lavatory: '화장실',
  lavatory_accessible: '장애인 화장실',
  galley: '갤리',
  exit: '출입문',
  overwing_exit: '비상구',
  bassinet: '요람',
}
const restrictionLabels = {
  pet_designated: '반려동물 지정 좌석',
  disabled_designated: '장애인 지정 좌석',
  restricted_seat: '이용 제한석',
  exit_row_requirements: '비상구 좌석 이용 조건 확인',
}
const highlights = [
  ['none', '전체 좌석'],
  ['window', '창가석'],
  ['aisle', '통로석'],
  ['exitRow', '비상구열'],
]
const noRecommendations = []
const seatMarkers = ['accessible', 'bassinet', 'front', 'pet', 'legroom']

function facilitiesByRow(facilities, rows) {
  const rowNumbers = new Set(rows.map(([row]) => row))
  const before = new Map()
  const after = new Map()
  for (const facility of facilities) {
    const [, afterRow, beforeRow] = facility
    const useAfter = rowNumbers.has(afterRow)
    const target = useAfter ? after : before
    const row = useAfter ? afterRow : beforeRow
    if (!rowNumbers.has(row)) continue
    if (!target.has(row)) target.set(row, [])
    target.get(row).push(facility)
  }
  return { before, after }
}

function CabinFacilities({ facilities }) {
  if (!facilities?.length) return null
  return (
    <div className="cabin-facilities">
      {['L', 'C', 'R'].map((side) => (
        <div key={side}>
          {facilities.filter((facility) => facility[3] === side).map(([type]) => type)
            .filter((type) => Object.hasOwn(facilityNames, type))
            .map((type, index) => <span className="cabin-facility" data-facility={type} key={index}>{facilityNames[type]}</span>)}
        </div>
      ))}
    </div>
  )
}

function SeatDetails({ selected, layout }) {
  const seat = layout.seats[selected?.id]
  if (!seat) return <p className="field-help">좌석을 누르면 세부 정보를 볼 수 있어요.</p>

  const properties = ['legroom', 'front', 'bassinet', 'bulkhead']
    .filter((key) => partySeatMatches(seat, key))
    .map((key) => PARTY_PREFERENCES[key][0])
  const limits = RESTRICTIONS.filter((key) => hasSeatRestriction(seat, key)).map((key) => restrictionLabels[key])
  const location = ['window', 'aisle'].filter((key) => partySeatMatches(seat, key))
    .map((key) => PARTY_PREFERENCES[key][0])
  if (hasSeatTrait(seat, 'middle')) location.push('가운데 좌석')
  const facts = [
    ['좌석 위치', location.join(' · ')],
    ['구역', ['앞쪽', '중간', '뒤쪽'][seat[0]]],
    ['좌석 특성', properties.join(' · ')],
    ['화장실까지', seat[5] == null ? null : seat[5] + '열'],
    ['이용 조건', limits.join(' · ')],
  ].filter(([, value]) => value)

  return (
    <>
      <div className="cabin-seat-detail-heading">
        <strong>{selected.id}</strong>
        <span>{CABIN_LABELS[selected.cabin]}</span>
      </div>
      <dl>
        {facts.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </>
  )
}

function CabinRow({ row, code, groups, seats, passengers, candidates, highlight, selectedId, onSelect }) {
  return (
    <div className="cabin-row">
      <span className="cabin-row-number">{row}</span>
      <div className="cabin-row-seats">
        {groups.map((group, groupIndex) => (
          <div className="cabin-seat-group" key={groupIndex}>
            {[...group].map((letter, position) => {
              const id = row + letter
              const seat = seats[id]
              if (!seat || letter === '.') {
                return <span className="cabin-seat cabin-seat-gap" data-cabin={code} key={position} aria-hidden="true" />
              }
              const passenger = passengers.get(id)
              const candidate = candidates?.has(id)
              const emphasized = highlight !== 'none' && partySeatMatches(seat, highlight)
              const exit = partySeatMatches(seat, 'exitRow')
              const markers = seatMarkers.filter((key) => partySeatMatches(seat, key))
              const label = [id, CABIN_LABELS[code], exit && '비상구열',
                passenger ? '승객 ' + passenger + ' 추천' : candidate && '일행 배치 후보',
                ...markers.map((key) => PARTY_PREFERENCES[key][0])]
                .filter(Boolean).join(' · ')
              return (
                <button
                  className="cabin-seat"
                  type="button"
                  key={position}
                  data-cabin={code}
                  data-seat={id}
                  data-recommended={passenger || undefined}
                  data-candidate={candidate || undefined}
                  data-emphasized={emphasized || undefined}
                  aria-label={label}
                  aria-pressed={selectedId === id}
                  title={label}
                  onClick={() => onSelect({ id, cabin: code })}
                >
                  {letter}
                  {markers.length > 0 && (
                    <span className="cabin-seat-markers" aria-hidden="true">
                      {markers.map((key) => <Icon key={key} name={key} size={9} />)}
                    </span>
                  )}
                  {exit && <span className="cabin-seat-exit" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      <span className="cabin-row-number" aria-hidden="true">{row}</span>
    </div>
  )
}

export default function SeatMap({ layout, cabin, recommendationCabin, example = noRecommendations, candidates }) {
  const map = useRef(null)
  const [selected, setSelected] = useState(null)
  const [highlight, setHighlight] = useState('none')
  const passengers = new Map()
  for (const block of example) {
    block.ids.forEach((id, index) => passengers.set(id, block.people[index] + 1))
  }
  const rows = layout.rows.filter((row) => !cabin || row[1] === cabin)
  const decks = [...new Set(rows.map((row) => row[3] ?? 1))].sort()
  const presentCabins = [...new Set(rows.map((row) => row[1]))]
  const visibleSeats = rows.flatMap(([row, , groups]) => [...groups.join('')].map((letter) => layout.seats[row + letter]))
  const presentMarkers = seatMarkers.filter((key) => visibleSeats.some((seat) => partySeatMatches(seat, key)))
  const firstExampleSeat = example[0]?.ids[0]
  const activeSeat = selected?.example === example
    ? selected.seat
    : firstExampleSeat ? { id: firstExampleSeat, cabin: recommendationCabin ?? cabin } : null

  useEffect(() => {
    const container = map.current
    const first = firstExampleSeat
      ? container.querySelector(`[data-seat="${CSS.escape(firstExampleSeat)}"]`)
      : container.querySelector('[data-candidate]')
    if (first) {
      container.scrollTop = first.getBoundingClientRect().top
        - container.getBoundingClientRect().top + container.scrollTop - 20
    }
  }, [firstExampleSeat, example, candidates])

  return (
    <div className="cabin-viewer">
      <div className="cabin-toolbar">
        <div className="cabin-legend" aria-label="좌석도 범례">
          {presentCabins.map((code) => <span key={code} data-cabin={code}>{CABIN_LABELS[code]}</span>)}
          {passengers.size > 0 && <span className="cabin-legend-recommended">승객별 예시 조합</span>}
          {candidates?.size > 0 && (
            <span className="cabin-legend-candidate">{passengers.size > 0 ? '조건에 맞는 후보 좌석' : '일행 배치 후보'}</span>
          )}
        </div>
        {passengers.size === 0 && !candidates?.size && (
          <label className="cabin-highlight">
            좌석 강조
            <select value={highlight} onChange={(event) => setHighlight(event.target.value)}>
              {highlights.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
        )}
      </div>
      {presentMarkers.length > 0 && (
        <ul className="cabin-feature-legend" aria-label="좌석 특성">
          {presentMarkers.map((key) => (
            <li key={key}><Icon name={key} size={14} />{PARTY_PREFERENCES[key][0]}</li>
          ))}
        </ul>
      )}
      <div className="cabin-viewer-content">
        <div className="cabin-scroll" ref={map} role="region" aria-label="좌석 배치도" tabIndex={0}>
          {decks.map((deck) => {
            const deckRows = rows.filter((row) => (row[3] ?? 1) === deck).sort((a, b) => a[0] - b[0])
            const facilities = (layout.facilities || []).filter((facility) => (facility[4] ?? 1) === deck)
            const markers = facilitiesByRow(facilities, deckRows)
            return (
              <section className="cabin-fuselage" key={deck} aria-label={deck + '층 좌석 배치'}>
                <h4 className="cabin-nose">▲ {decks.length > 1 ? deck + '층 기수' : '기수'}</h4>
                {deckRows.map(([row, code, groups], index) => (
                  <Fragment key={row}>
                    <CabinFacilities facilities={markers.before.get(row)} />
                    {code !== deckRows[index - 1]?.[1] && <h5 className="cabin-class">{CABIN_LABELS[code]}</h5>}
                    <CabinRow
                      row={row}
                      code={code}
                      groups={groups}
                      seats={layout.seats}
                      passengers={passengers}
                      candidates={candidates}
                      highlight={highlight}
                      selectedId={activeSeat?.id}
                      onSelect={(seat) => setSelected({ seat, example })}
                    />
                    <CabinFacilities facilities={markers.after.get(row)} />
                  </Fragment>
                ))}
              </section>
            )
          })}
        </div>
        <aside className="cabin-seat-details" aria-live="polite" aria-label="좌석 상세">
          <h4>좌석 상세</h4>
          <SeatDetails selected={activeSeat} layout={layout} />
        </aside>
      </div>
    </div>
  )
}
