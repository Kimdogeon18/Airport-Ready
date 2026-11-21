export default function SeatPatternCards({ options, chosen, common, onSelect }) {
  return (
    <fieldset className="seat-patterns">
      <legend>어떻게 나눠 앉으실래요?</legend>
      <div className="seat-pattern-grid">
        {options.map(({ key, label, example, needsDesignated }) => (
          <button key={key} type="button" className="seat-pattern-card"
            aria-pressed={chosen === key} disabled={!example} onClick={() => onSelect(key)}>
            <strong>{label}</strong>
            {example ? (
              <div className="seat-pattern-diagram" aria-hidden="true">
                {example.map(({ row, groups, seats, deck }) => (
                  <div className="seat-pattern-row" key={deck + ':' + row}>
                    {!common && <span>{example.some((entry) => entry.deck !== deck) ? deck + '층 ' : ''}{row}열</span>}
                    {groups.map((group, index) => (
                      <div className="seat-pattern-group" key={index}>
                        {[...group].map((letter, position) => (
                          <span className="seat-pattern-cell" key={position}
                            data-placed={seats.has(row + letter) || undefined}
                            data-gap={letter === '.' || undefined}>
                            {common ? '' : letter}
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : <small>같은 열에 배치할 수 없어요</small>}
            {needsDesignated && <small>지정 좌석 이용 조건 확인</small>}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
