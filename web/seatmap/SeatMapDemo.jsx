// 좌석맵 사용 예시 화면: 배치 고르기 + 조건 강조 + 좌석 상세. 좌석 추천 화면을 만들 때 참고용.
import { useEffect, useState } from "react";
import SeatMap, { CLASS_LABEL, useSeatLayout } from "./SeatMap";

const API = import.meta.env.VITE_API_BASE ?? "";
const FILTERS = {
  none: ["강조 없음", null],
  window: ["창가", (s) => s.traits.window],
  aisle: ["복도", (s) => s.traits.aisle],
  lav: ["화장실 가까움", (s) => (s.traits.lavatory_score ?? -1) >= 80],
  exit: ["빨리 내림", (s) => (s.traits.exit_door_score ?? -1) >= 80],
  quiet: ["엔진 조용함", (s) => (s.traits.engine_quiet_score ?? -1) >= 80],
  legroom: ["레그룸", (s) => s.traits.extra_legroom || s.traits.bulkhead],
  bassinet: ["아기 요람", (s) => s.traits.bassinet],
};

export default function SeatMapDemo() {
  const [layouts, setLayouts] = useState([]);
  const [layoutId, setLayoutId] = useState(null);
  const [filter, setFilter] = useState("none");
  const [selected, setSelected] = useState(null);
  const { layout, loading, error } = useSeatLayout(layoutId);

  useEffect(() => {
    fetch(`${API}/api/seat-layouts`).then((r) => r.json()).then((list) => {
      setLayouts(list);
      if (list.length) setLayoutId(list[0].layout_id);
    });
  }, []);

  const seat = layout && selected ? layout.seats[selected] : null;
  const t = seat?.traits || {};
  const score = (v) => (v == null ? "대상 아님" : `${v}점`);

  return (
    <div style={{ display: "grid", gap: 12, maxWidth: 760, margin: "0 auto", padding: 16 }}>
      <select value={layoutId ?? ""} onChange={(e) => { setLayoutId(Number(e.target.value)); setSelected(null); }}>
        {layouts.map((l) => <option key={l.layout_id} value={l.layout_id}>{l.airline_name} {l.display_name}</option>)}
      </select>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {Object.entries(FILTERS).map(([k, [label]]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
                  style={{ fontWeight: filter === k ? 700 : 400 }}>{label}</button>
        ))}
      </div>
      {loading && <p>불러오는 중…</p>}
      {error && <p role="alert">{error.message}</p>}
      {seat && (
        <p>
          <b>{selected}</b> {CLASS_LABEL[t.cabin_class]} · {t.window ? "창가" : t.aisle ? "복도" : "가운데"} ·
          화장실 {score(t.lavatory_score)} · 빠른 하차 {score(t.exit_door_score)} · 엔진 조용함 {score(t.engine_quiet_score)}
          {t.bassinet && " · 요람"}{(t.extra_legroom || t.bulkhead) && " · 넓은 다리 공간"}
        </p>
      )}
      <SeatMap layout={layout} highlight={FILTERS[filter][1]} selected={selected} onSelect={(no) => setSelected(no)} />
    </div>
  );
}
