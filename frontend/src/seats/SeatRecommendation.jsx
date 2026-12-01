import { useMemo, useRef, useState } from 'react'
import Panel from '../components/Panel.jsx'
import SeatMap from './SeatMap.jsx'
import SeatPatternCards, { SeatPatternPreview } from './SeatPatternCards.jsx'
import {
  FIXED_PARTY_PREFERENCES, PARTY_PREFERENCES, matchPartyPassengers, partyBlocks,
  partyMatch, partyOptions, partySeatMatches, recommendParty,
} from '../../../viewer/party.js'
import { CABIN_LABELS, hasSeatRestriction, hasSeatTrait } from '../../../viewer/seatTraits.js'
import { recommendTop3 } from './aiRecommend.js'
import { DISLIKES, SCORE_PREFERENCES } from './seatScoring.js'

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
  const [aiBusy, setAiBusy] = useState(false)
  const [aiNote, setAiNote] = useState('')
  const [scoreOrder, setScoreOrder] = useState([])
  const [avoid, setAvoid] = useState([])
  const preferencesField = useRef(null)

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
    setOutcome(null)
  }

  function togglePreference(key, checked) {
    setRecipients((previous) => {
      const next = { ...previous }
      if (checked) next[key] = size === 1 ? [0] : []
      else delete next[key]
      return next
    })
    setOutcome(null)
  }

  function togglePassenger(key, person, checked) {
    setRecipients((previous) => ({
      ...previous,
      [key]: checked ? [...previous[key], person] : previous[key].filter((index) => index !== person),
    }))
    setOutcome(null)
  }

  function movePriorityUp(key) {
    const previousKey = softPriorities[softPriorities.indexOf(key) - 1]
    const reordered = [...priorities]
    const index = reordered.indexOf(key)
    const previousIndex = reordered.indexOf(previousKey)
    reordered[index] = previousKey
    reordered[previousIndex] = key
    setRecipients(Object.fromEntries(reordered.map((item) => [item, recipients[item]])))
    setOutcome(null)
  }

  function toggleScore(key, checked) {
    setScoreOrder((previous) => checked ? [...previous, key] : previous.filter((item) => item !== key))
    setOutcome(null)
  }

  function moveScoreUp(key) {
    setScoreOrder((previous) => {
      const next = [...previous]
      const index = next.indexOf(key)
      ;[next[index - 1], next[index]] = [next[index], next[index - 1]]
      return next
    })
    setOutcome(null)
  }

  function pickCandidate(top, index, requests) {
    const candidate = top[index]
    setOutcome({ result: { example: candidate.example, eligible: new Set(candidate.seats) }, top, picked: index, alternatives: [], requests })
  }

  async function submit(event) {
    event.preventDefault()
    if (!chosen || layoutConflict || missingRecipients || aiBusy) return
    const requests = people.map((person) => priorities.filter((key) => recipients[key].includes(person)))
    setAiNote('')
    // 후보 3개 (점수 계산 + AI 선택). 후보 배치 공통 추천(common)은 좌석번호가 실제 자리가 아니라 기존 계산만 쓴다.
    // 조건을 다 지키는 조합이 없으면 아래 기존 계산이 "양보할 조건" 대안을 보여 준다.
    if (!common) {
      setAiBusy(true)
      const top = await recommendTop3({ layout, cabin, pattern: chosen.pattern, requests, location, scoreOrder, avoid })
      setAiBusy(false)
      if (top.candidates.length) {
        pickCandidate(top.candidates, 0, requests)
        setAiNote(top.note || '')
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
              setOutcome(null)
            }}
          />
        )}
        {size > 1 && options.length > 0 && (
          <label className="option">
            <input type="checkbox" checked={sameRow} onChange={(event) => {
              setSameRow(event.target.checked)
              setOutcome(null)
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
              setOutcome(null)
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
                <legend>점수 조건 (고른 순서가 중요도예요)</legend>
                <div className="seat-condition-options">
                  {Object.entries(SCORE_PREFERENCES).map(([key, [label]]) => (
                    <label className="option" key={key}>
                      <input type="checkbox" checked={scoreOrder.includes(key)}
                        onChange={(event) => toggleScore(key, event.target.checked)} />
                      {label}
                    </label>
                  ))}
                </div>
                {scoreOrder.length > 1 && (
                  <ol className="seat-priority">
                    {scoreOrder.map((key, index) => (
                      <li key={key}>
                        {SCORE_PREFERENCES[key][0]}
                        {index > 0 && (
                          <button className="button secondary" type="button" onClick={() => moveScoreUp(key)}
                            aria-label={SCORE_PREFERENCES[key][0] + ' 중요도 올리기'}>위로</button>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
                <p className="field-help">여러 개를 고르면 서로 양보한 중간 자리가 점수가 높아요. 안 고르면 셋을 같은 비중으로 봐요.</p>
              </fieldset>
            )}
            {!common && (
              <fieldset className="seat-conditions">
                <legend>피하고 싶은 자리 (고르면 후보에서 빼요)</legend>
                <div className="seat-condition-options">
                  {Object.entries(DISLIKES).map(([key, { label }]) => (
                    <label className="option" key={key}>
                      <input type="checkbox" checked={avoid.includes(key)} onChange={(event) => {
                        setAvoid((previous) => event.target.checked ? [...previous, key] : previous.filter((item) => item !== key))
                        setOutcome(null)
                      }} />
                      {label}
                    </label>
                  ))}
                </div>
                <p className="field-help">안 골라도 가운데·화장실/갤리 바로 옆·등받이 제한·요람 근처 자리는 점수를 깎아요.</p>
              </fieldset>
            )}
            {missingRecipients && (
              <p className="field-help">선택한 조건마다 해당하는 승객을 골라 주세요.</p>
            )}
            <div className="actions">
              <button className="button" disabled={layoutConflict || missingRecipients || aiBusy}>
                {aiBusy ? '추천 후보를 고르는 중…' : '추천 조합 보기'}
              </button>
            </div>
            {aiNote && <p className="field-help" role="status">{aiNote}</p>}
          </>
        )}
      </form>

      {outcome && (
        <section className="seat-recommendation-result" aria-label="좌석 추천 결과">
          {outcome.result ? (
            <>
              <h3 aria-live="polite">{CABIN_LABELS[cabin]} {common ? '공통 추천 조건' : '추천 배치'}</h3>
              {outcome.kept && <AlternativeConditions requests={outcome.requests} kept={outcome.kept} />}
              {outcome.top && (
                <fieldset className="seat-conditions">
                  <legend>추천 순위 · 점수 높은 순서 · 눌러서 좌석도에서 비교</legend>
                  {outcome.top.map((candidate, index) => (
                    <label className="option seat-alternative" key={candidate.seats.join()}>
                      <input type="radio" name="seat-candidate" checked={index === outcome.picked}
                        onChange={() => pickCandidate(outcome.top, index, outcome.requests)} />
                      <span className="seat-alternative-conditions">
                        <strong className="seat-rank">
                          <span className={'seat-rank-badge rank-' + (index + 1)}>{index + 1}위</span>
                          {candidate.seats.join(' · ')} · 종합 {candidate.score}점
                          {index > 0 && <span className="seat-rank-gap">{index}위보다 {Math.round((outcome.top[index - 1].score - candidate.score) * 10) / 10}점 낮음</span>}
                        </strong>
                        <span>화장실 {candidate.parts.lav} · 엔진 소음 {candidate.parts.quiet} · 출입문 {candidate.parts.door}
                          {candidate.split ? ` · 일행 거리 -${candidate.split}` : ''}</span>
                        {candidate.details?.map((detail) => (
                          <span key={detail.seat}>
                            {detail.seat} {detail.position} {detail.score}점
                            {detail.minus.length > 0 && ` · 감점 ${detail.minus.join(', ')}`}
                            {detail.plus.length > 0 && ` · 가점 ${detail.plus.join(', ')}`}
                          </span>
                        ))}
                        {candidate.reason && <span>{candidate.ai ? 'AI(Claude) · ' : ''}{candidate.reason}</span>}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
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
                  setOutcome(null)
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
      <h3>{layout.title} 전체 좌석표</h3>
      <SeatMap layout={layout} recommendationCabin={cabin} example={outcome?.result?.example}
        candidates={outcome?.result?.eligible ?? (!outcome && size > 1 ? preview?.eligible : undefined)} />
    </Panel>
  )
}
