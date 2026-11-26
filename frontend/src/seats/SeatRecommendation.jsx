import { useMemo, useRef, useState } from 'react'
import Panel from '../components/Panel.jsx'
import SeatMap from './SeatMap.jsx'
import SeatPatternCards from './SeatPatternCards.jsx'
import {
  FIXED_PARTY_PREFERENCES, PARTY_PREFERENCES, matchPartyPassengers, partyBlocks,
  partyMatch, partyOptions, partyRowKey, partySeatMatches, recommendParty,
} from '../../../viewer/party.js'
import { CABIN_LABELS, hasSeatRestriction, hasSeatTrait } from '../../../viewer/seatTraits.js'

const recommendationCabins = ['Y', 'V']
const labelFor = (key) => PARTY_PREFERENCES[key][0]

function describeOmitted(requests, alternative) {
  return describeConditions(requests.map((keys, index) => keys.filter((key) => !alternative[index].includes(key))))
}

function describeConditions(requests) {
  return requests.flatMap((keys, index) => keys.map((key) =>
    (requests.length > 1 ? '승객 ' + (index + 1) + ' ' : '') + labelFor(key))).join(' · ')
}

function patternRows(rows, match) {
  const selected = new Set(match.example.map(({ row }) => row.joinKey))
  const seats = new Set(match.example.flatMap(({ ids }) => ids))
  return rows.filter((row) => selected.has(partyRowKey(row)))
    .map(([number, , groups, deck = 1]) => ({ row: number, groups, seats, deck }))
}

function commonSeatDescription(seat) {
  const positions = ['window', 'aisle'].filter((key) => partySeatMatches(seat, key))
  if (positions.length) return positions.map(labelFor).join(' / ')
  return hasSeatTrait(seat, 'middle') ? '가운데 좌석' : '좌석 위치 확인 필요'
}

export default function SeatRecommendation({ layout, common = false }) {
  const availableCabins = recommendationCabins.filter((cabin) => layout.rows.some((row) => row[1] === cabin))
  const [cabin, setCabin] = useState(availableCabins[0])
  const [size, setSize] = useState(1)
  const [patternKey, setPatternKey] = useState('')
  const [sameRow, setSameRow] = useState(false)
  const [splitDecks, setSplitDecks] = useState(false)
  const [recipients, setRecipients] = useState({})
  const [outcome, setOutcome] = useState(null)
  const [alternativeIndex, setAlternativeIndex] = useState(null)
  const [notice, setNotice] = useState('')
  const conditions = useRef(null)

  const location = useMemo(() => ({ sameRow, sameDeck: !splitDecks }), [sameRow, splitDecks])
  const blocks = useMemo(() => partyBlocks(layout, cabin, size, true), [layout, cabin, size])
  const options = useMemo(() => {
    const rows = layout.rows.filter((row) => row[1] === cabin)
    const ordinary = new Map(partyOptions(layout, cabin, size, !splitDecks).map((option) => [option.key, option]))
    return partyOptions(layout, cabin, size, !splitDecks, true).map((option) => {
      const standard = ordinary.get(option.key)
      const ordinaryMatch = standard && (sameRow
        ? partyMatch(standard.blocks, option.pattern, { ...location, exampleOnly: true })
        : standard.match)
      const structuralMatch = sameRow
        ? partyMatch(blocks, option.pattern, { ...location, exampleOnly: true })
        : option.match
      const match = ordinaryMatch || structuralMatch
      return { ...option, example: match && patternRows(rows, match), needsDesignated: Boolean(match && !ordinaryMatch) }
    })
  }, [layout, cabin, size, splitDecks, sameRow, blocks, location])
  const chosen = options.find(({ key }) => key === patternKey) || options[0]
  const priorities = Object.keys(recipients)
  const softPriorities = priorities.filter((key) => !FIXED_PARTY_PREFERENCES.has(key))
  const people = Array.from({ length: size }, (_, index) => index)
  const { decks, preferences } = useMemo(() => {
    const rows = layout.rows.filter((row) => row[1] === cabin)
    const seats = rows.flatMap(([row, , groups]) => [...groups.join('')].map((letter) => layout.seats[row + letter]))
      .filter((seat) => seat && !hasSeatRestriction(seat, 'restricted_seat'))
    return {
      decks: new Set(rows.map((row) => row[3])),
      preferences: Object.keys(PARTY_PREFERENCES).filter((key) =>
        (!common || !FIXED_PARTY_PREFERENCES.has(key)) && seats.some((seat) => partySeatMatches(seat, key)),
      ),
    }
  }, [layout, cabin, common])
  const preview = useMemo(() => {
    if (common || !chosen?.example) return null
    const fixed = Array.from({ length: size }, (_, person) => Object.keys(recipients)
      .filter((key) => FIXED_PARTY_PREFERENCES.has(key) && recipients[key].includes(person)))
    return matchPartyPassengers(layout, blocks, chosen.pattern, fixed, location)
  }, [blocks, chosen, common, layout, location, recipients, size])

  const unavailable = useMemo(() => {
    if (!chosen?.example || !Object.keys(recipients).length) return new Set()
    const fixed = Array.from({ length: size }, (_, person) => Object.keys(recipients)
      .filter((key) => FIXED_PARTY_PREFERENCES.has(key) && recipients[key].includes(person)))
    return new Set(preferences.filter((key) => {
      const groups = recipients[key]?.length ? [recipients[key]] : fixed.map((_, person) => [person])
      return !groups.some((group) => {
        const requests = fixed.map((keys, person) => group.includes(person) && !keys.includes(key) ? [...keys, key] : keys)
        return matchPartyPassengers(layout, blocks, chosen.pattern, requests, location, true)
      })
    }))
  }, [blocks, chosen, layout, location, preferences, recipients, size])

  function clearOutcome() {
    setOutcome(null)
    setNotice('')
  }

  function changeGroup(setValue, value) {
    setValue(value)
    setPatternKey('')
    setSameRow(false)
    setSplitDecks(false)
    setRecipients({})
    clearOutcome()
  }

  function togglePreference(key, checked) {
    setRecipients((previous) => {
      const next = { ...previous }
      if (checked) next[key] = size === 1 ? [0] : []
      else delete next[key]
      return next
    })
    clearOutcome()
  }

  function togglePassenger(key, person, checked) {
    setRecipients((previous) => ({
      ...previous,
      [key]: checked ? [...previous[key], person] : previous[key].filter((index) => index !== person),
    }))
    clearOutcome()
  }

  function movePriorityUp(key) {
    const previousKey = softPriorities[softPriorities.indexOf(key) - 1]
    const reordered = [...priorities]
    const index = reordered.indexOf(key)
    const previousIndex = reordered.indexOf(previousKey)
    reordered[index] = previousKey
    reordered[previousIndex] = key
    setRecipients(Object.fromEntries(reordered.map((item) => [item, recipients[item]])))
    clearOutcome()
  }

  function submit(event) {
    event.preventDefault()
    if (!chosen?.example) return
    const requests = people.map((person) => priorities.filter((key) => recipients[key].includes(person)))
    const recommendation = recommendParty(layout, blocks, chosen.pattern, priorities, requests, location)
    setNotice('')
    setOutcome({ ...recommendation, requests })
    setAlternativeIndex(recommendation.alternatives.length === 1 ? 0 : null)
  }

  function acceptAlternative() {
    const alternative = outcome.alternatives[alternativeIndex]
    const result = matchPartyPassengers(layout, blocks, chosen.pattern, alternative, location)
    setOutcome({
      result,
      alternatives: [],
      omitted: describeOmitted(outcome.requests, alternative),
    })
  }

  function revisitConditions() {
    clearOutcome()
    setNotice('조건을 바꾼 뒤 다시 추천을 받아보세요.')
    conditions.current?.querySelector('input:checked')?.focus()
  }

  return (
    <Panel title="일행 좌석 추천">
      <form onSubmit={submit}>
        <div className="seat-form-fields">
          <label>
            탑승 인원
            <select value={size} onChange={(event) => changeGroup(setSize, Number(event.target.value))}>
              {[1, 2, 3, 4].map((count) => <option key={count} value={count}>{count}명</option>)}
            </select>
          </label>
          <label>
            좌석 등급
            <select value={cabin} onChange={(event) => changeGroup(setCabin, event.target.value)}>
              {availableCabins.map((key) => <option key={key} value={key}>{CABIN_LABELS[key]}</option>)}
            </select>
          </label>
        </div>

        {size > 1 && options.length > 0 && (
          <SeatPatternCards options={options} chosen={chosen.key} common={common} onSelect={(key) => {
            setPatternKey(key)
            clearOutcome()
          }} />
        )}
        {size > 1 && chosen && (
          <label className="option">
            <input type="checkbox" checked={sameRow} onChange={(event) => {
              setSameRow(event.target.checked)
              clearOutcome()
            }} />
            모두 같은 열에 앉기
          </label>
        )}
        {size > 1 && decks.size > 1 && !sameRow && (
          <label className="option">
            <input type="checkbox" checked={splitDecks} onChange={(event) => {
              setSplitDecks(event.target.checked)
              clearOutcome()
            }} />
            다른 층에 나눠 앉아도 괜찮아요
          </label>
        )}
        {!chosen && <p className="field-help">이 등급에서 가능한 일행 배치를 찾지 못했어요.</p>}
        {chosen && !chosen.example && (
          <p role="status" className="field-help">이 배치는 한 열에 놓을 수 없어요. 다른 배치를 고르거나 같은 열 조건을 해제해 주세요.</p>
        )}

        {chosen && (
          <>
            <fieldset className="seat-conditions" ref={conditions}>
              <legend>원하는 좌석 조건</legend>
              <div className="seat-condition-options">
                {preferences.map((key) => (
                  <label className="option" key={key}>
                    <input type="checkbox" checked={Object.hasOwn(recipients, key)}
                      onChange={(event) => togglePreference(key, event.target.checked)} />
                    {labelFor(key)}
                    {unavailable.has(key) && <small className="seat-preference-warning">현재 배치에서 충족 어려움</small>}
                  </label>
                ))}
              </div>
            </fieldset>
            {size > 1 && priorities.map((key) => (
              <fieldset className="seat-conditions" key={key}>
                <legend>{labelFor(key)} · 해당 승객</legend>
                <div className="seat-condition-options">
                  {people.map((person) => (
                    <label className="option" key={person}>
                      <input type="checkbox" checked={recipients[key].includes(person)}
                        onChange={(event) => togglePassenger(key, person, event.target.checked)} />
                      승객 {person + 1}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            {softPriorities.length > 1 && (
              <section className="seat-priority">
                <h3>조건 우선순위</h3>
                <ol>
                  {softPriorities.map((key, index) => (
                    <li key={key}>
                      {labelFor(key)}
                      {index > 0 && (
                        <button className="button secondary" type="button" onClick={() => movePriorityUp(key)}
                          aria-label={labelFor(key) + ' 우선순위 올리기'}>위로</button>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {priorities.some((key) => !recipients[key].length) && (
              <p className="field-help">선택한 조건마다 해당하는 승객을 골라 주세요.</p>
            )}
            {notice && <p className="field-help" role="status">{notice}</p>}
            <div className="actions">
              <button className="button" disabled={!chosen.example || priorities.some((key) => !recipients[key].length)}>
                {priorities.length ? '추천 조합 보기' : '이대로 볼래요'}
              </button>
              {outcome?.result && (
                <button className="button secondary" type="button" onClick={clearOutcome}>배치 후보 다시 보기</button>
              )}
            </div>
          </>
        )}
      </form>

      {outcome && (
        <section className="seat-recommendation-result" aria-label="좌석 추천 결과">
          {outcome.result ? (
            <>
              <h3 aria-live="polite">{CABIN_LABELS[cabin]} {common ? '공통 추천 조건' : '추천 배치 예시'}</h3>
              {outcome.omitted && <p className="field-help">이번 조합에서 빠진 조건 · {outcome.omitted}</p>}
              <ul className="seat-recommendation-rows">
                {outcome.result.example.map((block) => (
                  <li key={block.ids.join('-')}>
                    <strong>{common
                      ? block.ids.length + '명 배치'
                      : (decks.size > 1 ? block.row.deck + '층 ' : '') + block.row.joinKey.split(':')[1] + '열'}
                    </strong>
                    <span>{block.ids.map((id, index) => {
                      const seat = common ? commonSeatDescription(layout.seats[id]) : id
                      return '승객 ' + (block.people[index] + 1) + ' ' + seat
                    }).join(' · ')}</span>
                  </li>
                ))}
              </ul>
              <p className="field-help">{common
                ? '후보 배치 모두에서 가능한 조합이에요. 좌석 번호와 예약 가능 여부는 항공사 좌석표에서 확인하세요.'
                : '좌석도 기준 추천이에요. 실제 좌석 선택 가능 여부는 항공사에서 확인하세요.'}</p>
            </>
          ) : outcome.alternatives.length ? (
            <>
              <h3 aria-live="polite">모든 조건을 만족하는 조합을 찾지 못했어요</h3>
              <fieldset className="seat-conditions">
                <legend>우선순위를 반영한 대안을 볼까요?</legend>
                {outcome.alternatives.map((alternative, index) => (
                  <div className="seat-alternative" key={index}>
                    {outcome.alternatives.length > 1 ? (
                      <label className="option">
                        <input type="radio" name="seat-alternative" checked={index === alternativeIndex}
                          onChange={() => setAlternativeIndex(index)} />
                        <span>충족 · {describeConditions(alternative)}<br />양보 · {describeOmitted(outcome.requests, alternative)}</span>
                      </label>
                    ) : <p>충족 · {describeConditions(alternative)}<br />양보 · {describeOmitted(outcome.requests, alternative)}</p>}
                  </div>
                ))}
              </fieldset>
              <div className="actions">
                <button className="button" type="button" onClick={acceptAlternative} disabled={alternativeIndex === null}>예, 대안 보기</button>
                <button className="button secondary" type="button" onClick={revisitConditions}>아니요, 조건 다시 고르기</button>
              </div>
            </>
          ) : (
            <>
              <p role="status">조건에 맞는 조합이 없어요. 일행 배치나 좌석 조건을 바꿔 보세요.</p>
              <button className="button secondary" type="button" onClick={revisitConditions}>조건 다시 고르기</button>
            </>
          )}
        </section>
      )}
      {!common && cabin && (
        <section className="seat-recommendation-result" aria-label="항공기 좌석도">
          <h3>좌석 배치도</h3>
          <SeatMap key={cabin} layout={layout} cabin={cabin}
            eligible={outcome ? outcome.result?.eligible : preview?.eligible}
            example={outcome?.result?.example}
            candidateLabel={outcome?.result ? '추천 후보' : '배치 후보'} />
        </section>
      )}
    </Panel>
  )
}
