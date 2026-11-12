// 좌석맵 컴포넌트 (담당: 이윤성). /api/seat-layouts/{id} 응답을 그대로 넘기면 그린다.
//
//   const { layout, loading, error } = useSeatLayout(layoutId);
//   <SeatMap layout={layout}
//            recommended={["28D", "29D", "31A"]}            // 추천 좌석 (초록, 순위 배지)
//            highlight={(seat) => seat.traits.window}        // 조건에 맞는 좌석 강조 (노랑), 나머지는 흐리게
//            selected={selectedSeat} onSelect={(no, seat) => setSelectedSeat(no)} />
//
// seat 객체: { zone, traits: {cabin_class, window, aisle, lavatory_score, exit_door_score, engine_quiet_score, ...}, restrictions }
import { useEffect, useState } from "react";
import "./SeatMap.css";

const API = import.meta.env.VITE_API_BASE ?? "";
export const CLASS_LABEL = { F: "일등석", C: "비즈니스석", V: "프리미엄석", Y: "일반석" };
const FAC = {
  lavatory: ["화장실", "lav"], lavatory_accessible: ["장애인 화장실", "lav"], galley: ["갤리", ""],
  exit: ["출입문", "exit"], overwing_exit: ["비상구", "ow"], bassinet: ["요람", "bas"],
};

export function useSeatLayout(layoutId) {
  const [layout, setLayout] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (layoutId == null) return;
    let alive = true;
    setLayout(null);
    setError(null);
    fetch(`${API}/api/seat-layouts/${layoutId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`좌석 배치를 불러오지 못했어요 (${r.status})`))))
      .then((d) => alive && setLayout(d))
      .catch((e) => alive && setError(e));
    return () => { alive = false; };
  }, [layoutId]);
  return { layout, error, loading: layoutId != null && !layout && !error };
}

function FacilityRow({ items }) {
  const cell = (side) =>
    items.filter((f) => f.side === side).map((f, i) => {
      const [name, cls] = FAC[f.type] || [f.type, ""];
      return <b key={i} className={`sm-fac ${cls}`}>{name}</b>;
    });
  return (
    <div className="sm-facrow" aria-hidden="true">
      <span />
      <div className="sm-facs"><span className="l">{cell("L")}</span><span className="c">{cell("C")}</span><span className="r">{cell("R")}</span></div>
      <span />
    </div>
  );
}

export default function SeatMap({ layout, recommended = [], highlight, selected, onSelect, showLegend = true, autoDark = true }) {
  if (!layout) return null;
  const rank = new Map(recommended.map((no, i) => [no, i + 1]));
  const facs = layout.facilities || [];
  const rows = [...(layout.rows || [])].sort((a, b) => (a.deck || 1) - (b.deck || 1) || a.row - b.row);
  const twoDecks = rows.some((r) => r.deck === 2);
  const focusing = Boolean(highlight) || recommended.length > 0;

  const decks = [];
  for (const r of rows) {
    const d = r.deck || 1;
    if (!decks.length || decks[decks.length - 1].deck !== d) decks.push({ deck: d, rows: [] });
    decks[decks.length - 1].rows.push(r);
  }

  const renderDeck = ({ deck, rows: deckRows }) => {
    const onDeck = (f) => !twoDecks || (f.deck || 1) === deck;
    const out = [];
    let prevClass = null;
    if (twoDecks) out.push(<div key="deck" className="sm-label">{deck}층</div>);
    for (const r of deckRows) {
      const before = facs.filter((f) => f.after_row == null && f.before_row === r.row && onDeck(f));
      if (before.length) out.push(<FacilityRow key={`b${r.row}`} items={before} />);
      if (r.cabin_class !== prevClass) {
        out.push(<div key={`c${r.row}`} className="sm-label">{CLASS_LABEL[r.cabin_class]} · {r.cabin_class}</div>);
        prevClass = r.cabin_class;
      }
      const letters = r.groups.join("").replace(/\./g, "");
      const exitRow = [...letters].some((x) => layout.seats[`${r.row}${x}`]?.traits?.exit_row);
      const rn = <span className={`sm-rn${exitRow ? " exit" : ""}`} title={exitRow ? "비상구 열" : undefined}>{r.row}</span>;
      out.push(
        <div key={`r${r.row}`} className="sm-row">
          {rn}
          <div className="sm-seats">
            {r.groups.map((g, gi) => (
              <div key={gi} className="sm-grp">
                {[...g].map((x, xi) => {
                  if (x === ".") return <span key={xi} className="sm-gap" />;  // 배치도에서 확인한 빈 자리
                  const no = `${r.row}${x}`;
                  const seat = layout.seats[no];
                  const n = rank.get(no);
                  const hit = !n && highlight && seat && highlight(seat, no);
                  const state = n ? "rec" : hit ? "hit" : focusing ? "dim" : "";
                  return (
                    <button key={xi} type="button" className={`sm-seat ${state}`} data-c={r.cabin_class}
                            aria-pressed={selected === no} aria-label={`${no} ${CLASS_LABEL[r.cabin_class]}${n ? ` 추천 ${n}위` : ""}`}
                            onClick={() => onSelect?.(no, seat)}>
                      {x}
                      {n && <span className="sm-rank">{n}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          {rn}
        </div>,
      );
      const after = facs.filter((f) => f.after_row === r.row && onDeck(f));
      if (after.length) out.push(<FacilityRow key={`a${r.row}`} items={after} />);
    }
    return (
      <div key={deck}>
        <div className="sm-nose">▲ 기수{twoDecks ? ` (${deck}층)` : ""}</div>
        <div className="sm-body">{out}</div>
      </div>
    );
  };

  const classes = [...new Set(rows.map((r) => r.cabin_class))];
  return (
    <div className={`sm${autoDark ? " sm-auto" : ""}`}>
      {showLegend && (
        <div className="sm-legend">
          {classes.map((c) => <span key={c}><i style={{ borderColor: `var(--sm-${c.toLowerCase()})` }} />{CLASS_LABEL[c]}</span>)}
          {recommended.length > 0 && <span><i style={{ borderColor: "var(--sm-rec)", background: "var(--sm-rec)" }} />추천 좌석</span>}
          {highlight && <span><i style={{ borderColor: "var(--sm-hit)", background: "var(--sm-hit)" }} />조건에 맞는 좌석</span>}
        </div>
      )}
      <div className="sm-scroll">{decks.map(renderDeck)}</div>
    </div>
  );
}
