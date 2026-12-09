import { useEffect, useMemo, useRef, useState } from 'react'
import Panel from '../components/Panel.jsx'
import SeatMap from './SeatMap.jsx'
import SeatPatternCards, { SeatPatternPreview } from './SeatPatternCards.jsx'
import {
  FIXED_PARTY_PREFERENCES, PARTY_PREFERENCES, matchPartyPassengers, partyBlocks,
  partyMatch, partyOptions, partySeatMatches, recommendParty,
} from '../../../viewer/party.js'
import { CABIN_LABELS, hasSeatRestriction, hasSeatTrait } from '../../../viewer/seatTraits.js'
import { USE_AI, fetchReasons, recommendTop3 } from './aiRecommend.js'
import { DISLIKES } from './seatScoring.js'
import { describeCandidate } from './seatReason.js'

const recommendationCabins = ['Y', 'V']
const labelFor = (key) => PARTY_PREFERENCES[key][0]

function AlternativeConditions({ id, requests, kept }) {
  return (
    <span className="seat-alternative-conditions" id={id}>
      {requests.map((keys, index) => {
        if (!keys.length) return null
        const lost = keys.filter((key) => !kept[index].includes(key))
        return (
          <span key={index}>
            <strong>승객 {index + 1}</strong>
            {kept[index].length > 0 && <span>유지 · {kept[index].map(labelFor).join(', ')}</span>}
            {lost.length > 0 && <span>양보 · {lost.map(labelFor).join(', ')}</span>}
          </span>
        )
      })}
    </span>
  )
}

function commonSeatDescription(seat) {
  const positions = ['window', 'aisle'].filter((key) => partySeatMatches(seat, key))
  if (positions.length) return positions.map(labelFor).join(' / ')
  return hasSeatTrait(seat, 'middle') ? '가운데 좌석' : '좌석 위치 확인 필요'
}

export default function SeatRecommendation({ layout, common = false, example = false }) {
  const availableCabins = recommendationCabins.filter((cabin) => layout.rows.some((row) => row[1] === cabin))
  const [cabin, setCabin] = useState(availableCabins[0])
  const [size, setSize] = useState(1)
  const [patternKey, setPatternKey] = useState('')
  const [sameRow, setSameRow] = useState(false)
  const [splitDecks, setSplitDecks] = useState(false)
  const [recipients, setRecipients] = useState({})
  const [outcome, setOutcome] = useState(null)
  const [alternativeIndex, setAlternativeIndex] = useState(null)
  const [note, setNote] = useState('')
  const [avoid, setAvoid] = useState([])
  const preferencesField = useRef(null)
  const reasonController = useRef(null)
  useEffect(() => () => reasonController.current?.abort(), [])
  const reasonRequest = useRef(0)
  const [reasons, setReasons] = useState(null)  // null: 쓰는 중, []: 없음
  const [reasonNote, setReasonNote] = useState('')

  function clearRecommendation() {
    reasonController.current?.abort()
    reasonRequest.current += 1
    setReasons([])
    setReasonNote('')
    setNote('')
    setOutcome(null)
  }

  const options = useMemo(() => partyOptions(layout, cabin, size, !splitDecks), [layout, cabin, size, splitDecks])
  const chosen = size === 1 ? options[0] : options.find(({ key }) => key === patternKey)
  const priorities = Object.keys(recipients)
  const softPriorities = priorities.filter((key) => !FIXED_PARTY_PREFERENCES.has(key))
  const people = Array.from({ length: size }, (_, index) => index)
  const location = { sameRow, sameDeck: !splitDecks }
  const { decks, preferences } = useMemo(() => {
    const rows = layout.rows.filter((row) => row[1] === cabin)
    const seats = rows.flatMap(([row, , groups]) => [...groups.join('')].map((letter) => layout.seats[row + letter]))
      .filter((seat) => seat && !hasSeatRestriction(seat, 'restricted_seat'))
    return {
      decks: new Set(rows.map((row) => row[3] ?? 1)),
      preferences: Object.keys(PARTY_PREFERENCES).filter((key) =>
        (!common || !FIXED_PARTY_PREFERENCES.has(key)) && seats.some((seat) => partySeatMatches(seat, key)),
      ),
    }
  }, [layout, cabin, common])
  const sameRowMatches = useMemo(() => {
    if (!sameRow) return null
    return new Map(options.map((option) => [
      option.key,
      option.pattern.length === 1 ? option.match : partyMatch(option.blocks, option.pattern, { sameRow: true }),
    ]))
  }, [options, sameRow])
  const preview = sameRow ? sameRowMatches?.get(chosen?.key) : chosen?.match
  const layoutConflict = sameRow && Boolean(chosen) && !preview
  const missingRecipients = priorities.some((key) => !recipients[key].length)

  function changeGroup(setValue, value) {
    setValue(value)
    setPatternKey('')
    setSameRow(false)
    setSplitDecks(false)
    setRecipients({})
    clearRecommendation()
  }

  function togglePreference(key, checked) {
    setRecipients((previous) => {
      const next = { ...previous }
      if (checked) next[key] = size === 1 ? [0] : []
      else delete next[key]
      return next
    })
    clearRecommendation()
  }

  function togglePassenger(key, person, checked) {
    setRecipients((previous) => ({
      ...previous,
      [key]: checked ? [...previous[key], person] : previous[key].filter((index) => index !== person),
    }))
    clearRecommendation()
  }

  function movePriorityUp(key) {
    const previousKey = softPriorities[softPriorities.indexOf(key) - 1]
    const reordered = [...priorities]
    const index = reordered.indexOf(key)
    const previousIndex = reordered.indexOf(previousKey)
    reordered[index] = previousKey
    reordered[previousIndex] = key
    setRecipients(Object.fromEntries(reordered.map((item) => [item, recipients[item]])))
    clearRecommendation()
  }

  function pickCandidate(top, index, requests) {
    const candidate = top[index]
    setOutcome({ result: { example: candidate.example, eligible: new Set(candidate.seats) }, top, picked: index, alternatives: [], requests })
  }

  function submit(event) {
    event.preventDefault()
    if (!chosen || layoutConflict || missingRecipients) return
    const requests = people.map((person) => priorities.filter((key) => recipients[key].includes(person)))
    clearRecommendation()
    // 추천 1·2·3위. 후보 배치 공통 추천(common)은 좌석번호가 실제 자리가 아니라 기존 계산만 쓴다.
    // 조건을 다 지키는 조합이 없으면 아래 기존 계산이 "양보할 조건" 대안을 보여 준다.
    if (!common) {
      const top = recommendTop3({ layout, cabin, pattern: chosen.pattern, requests, location, avoid })
      if (top.candidates.length) {
        pickCandidate(top.candidates, 0, requests)
        setNote(top.note || '')
        // 순위는 바로 보여 주고, Claude 가 쓴 이유는 오는 대로 채운다 (조건을 바꿔 다시 누르면 이전 답은 버린다)
        const ticket = ++reasonRequest.current
        const controller = new AbortController()
        reasonController.current = controller
        setReasons(USE_AI ? null : [])
        fetchReasons({ layout, top: top.candidates, requests, avoid, signal: controller.signal,
          onStatus: (message) => { if (ticket === reasonRequest.current) setReasonNote(message) },
        }).then((list) => {
          if (ticket === reasonRequest.current) setReasons(list)
        })
        setAlternativeIndex(null)
        return
      }
    }
    const blocks = partyBlocks(layout, cabin, size, true)
    const recommendation = recommendParty(layout, blocks, chosen.pattern, priorities, requests, location)
    setOutcome({ ...recommendation, requests })
    setAlternativeIndex(null)
  }

  function acceptAlternative() {
    const alternative = outcome.alternatives[alternativeIndex]
    if (!alternative) return
    const blocks = partyBlocks(layout, cabin, size, true)
    const result = matchPartyPassengers(layout, blocks, chosen.pattern, alternative, location)
    setOutcome({
      result,
      alternatives: [],
      requests: outcome.requests,
      kept: alternative,
    })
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
          <SeatPatternCards
            layout={layout}
            options={options}
            chosen={chosen}
            sameRowMatches={sameRowMatches}
            common={common}
            onSelect={(key) => {
              if (key === patternKey) return
              setPatternKey(key)
              clearRecommendation()
            }}
          />
        )}
        {size > 1 && options.length > 0 && (
          <label className="option">
            <input type="checkbox" checked={sameRow} onChange={(event) => {
              setSameRow(event.target.checked)
              clearRecommendation()
            }} />
            모두 같은 열에 앉기
          </label>
        )}
        {layoutConflict && (
          <p className="field-help" role="status">이 배치는 한 열에 모두 앉을 수 없어요. 가능한 배치를 고르거나 같은 열 조건을 해제하세요.</p>
        )}
        {size > 1 && decks.size > 1 && !sameRow && (
          <label className="option">
            <input type="checkbox" checked={splitDecks} onChange={(event) => {
              setSplitDecks(event.target.checked)
              setSameRow(false)
              clearRecommendation()
            }} />
            다른 층에 나눠 앉아도 괜찮아요
          </label>
        )}
        {!options.length && <p className="field-help">이 등급에서 가능한 일행 배치를 찾지 못했어요.</p>}

        {chosen && (
          <>
            <fieldset className="seat-conditions" ref={preferencesField} tabIndex={-1}>
              <legend>원하는 좌석 조건</legend>
              <div className="seat-condition-options">
                {preferences.map((key) => (
                  <label className="option" key={key}>
                    <input type="checkbox" checked={Object.hasOwn(recipients, key)}
                      onChange={(event) => togglePreference(key, event.target.checked)} />
                    {labelFor(key)}
                  </label>
                ))}
              </div>
            </fieldset>
            {size > 1 && priorities.map((key) => (
              <fieldset className="seat-conditions" key={key}>
                <legend>{labelFor(key)}을 원하는 승객</legend>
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
            {!common && (
              <fieldset className="seat-conditions">
                <legend>피하고 싶은 자리 (고르면 후보에서 빼요)</legend>
                <div className="seat-condition-options">
                  {Object.entries(DISLIKES).map(([key, { label }]) => (
                    <label className="option" key={key}>
                      <input type="checkbox" checked={avoid.includes(key)} onChange={(event) => {
                        setAvoid((previous) => event.target.checked ? [...previous, key] : previous.filter((item) => item !== key))
                        clearRecommendation()
                      }} />
                      {label}
                    </label>
                  ))}
                </div>
                <p className="field-help">안 골라도 이런 자리는 되도록 뒤 순위로 보내요.</p>
              </fieldset>
            )}
            {missingRecipients && (
              <p className="field-help">선택한 조건마다 해당하는 승객을 골라 주세요.</p>
            )}
            <div className="actions">
              <button className="button" disabled={layoutConflict || missingRecipients}>
                추천 조합 보기
              </button>
            </div>
            {note && <p className="field-help" role="status">{note}</p>}
          </>
        )}
      </form>

      {outcome && (
        <section className="seat-recommendation-result" aria-label="좌석 추천 결과">
          {outcome.result ? (
            <>
              <h3 aria-live="polite">{CABIN_LABELS[cabin]} {common ? '공통 추천 조건' : example ? '추천 배치 예시' : '추천 배치'}</h3>
              {outcome.kept && <AlternativeConditions requests={outcome.requests} kept={outcome.kept} />}
              {outcome.top && (
                <fieldset className="seat-conditions">
                  <legend>추천 순위 · 눌러서 좌석도에서 비교</legend>
                  {outcome.top.map((candidate, index) => (
                    <label className="option seat-alternative" key={candidate.seats.join()}>
                      <input type="radio" name="seat-candidate" checked={index === outcome.picked}
                        onChange={() => pickCandidate(outcome.top, index, outcome.requests)} />
                      <span className="seat-alternative-conditions">
                        <strong className="seat-rank">
                          <span className={'seat-rank-badge rank-' + (index + 1)}>{index + 1}위</span>
                          {candidate.seats.join(' · ')}
                        </strong>
                        {candidate.area && <span className="seat-rank-reason">{candidate.area} 구역</span>}
                        <span className="seat-rank-reason">{reasons?.[index]
                          ? `AI 추천 이유 · ${reasons[index]}`
                          : `좌석 자료 기준 · ${describeCandidate(layout, candidate)}`}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
              {reasons === null && <p className="field-help" role="status">AI 추천 이유를 불러오는 중이에요.</p>}
              {reasonNote && <p className="field-help" role="status">{reasonNote}</p>}
              {common && (
                <figure className="seat-result-diagram">
                  <figcaption>추천 좌석 배치 · 숫자는 승객 순서예요</figcaption>
                  <SeatPatternPreview layout={layout} match={outcome.result} common showPassengers />
                </figure>
              )}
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
                : example ? '기종별 예시 배치의 추천이에요. 이 항공편의 실제 좌석 번호나 예약 가능 좌석으로 확정된 결과는 아니에요.'
                  : '좌석도 기준 추천이에요. 실제 좌석 선택 가능 여부는 항공사에서 확인하세요.'}</p>
            </>
          ) : outcome.alternatives.length ? (
            <>
              <h3 aria-live="polite">모든 조건을 만족하는 조합을 찾지 못했어요</h3>
              <fieldset className="seat-conditions">
                <legend>적용할 대안 선택</legend>
                {outcome.alternatives.map((alternative, index) => (
                  <label className="option seat-alternative" key={index}>
                    <input type="radio" name="seat-alternative" checked={index === alternativeIndex}
                      aria-label={`대안 ${index + 1}`} aria-describedby={`seat-alternative-${index}`}
                      onChange={() => setAlternativeIndex(index)} />
                    <AlternativeConditions id={`seat-alternative-${index}`} requests={outcome.requests} kept={alternative} />
                  </label>
                ))}
              </fieldset>
              <div className="actions">
                <button className="button" type="button" disabled={alternativeIndex === null} onClick={acceptAlternative}>이 대안으로 보기</button>
                <button className="button secondary" type="button" onClick={() => {
                  clearRecommendation()
                  setAlternativeIndex(null)
                  preferencesField.current?.focus()
                }}>조건 다시 고르기</button>
              </div>
            </>
          ) : (
            <p role="status">조건에 맞는 조합이 없어요. 일행 배치나 좌석 조건을 바꿔 보세요.</p>
          )}
        </section>
      )}
      <h3>{layout.title} {example ? '예시 좌석표' : '전체 좌석표'}</h3>
      <SeatMap layout={layout} recommendationCabin={cabin} example={outcome?.result?.example}
        candidates={outcome?.result?.eligible ?? (!outcome && size > 1 ? preview?.eligible : undefined)} />
    </Panel>
  )
}
