import {
  FIXED_PARTY_PREFERENCES, PARTY_PREFERENCES, matchPartyPassengers, partyBlocks,
  partyMatch, partyOptions, partyRowKey, partySeatMatches, recommendParty,
} from "./party.js";
import { CABIN_LABELS as CLASS, RESTRICTIONS, TRAITS, hasSeatRestriction, hasSeatTrait } from "./seatTraits.js";
const ZONES = ["front", "middle", "back"];
const LABEL = {
  window: "창가", aisle: "복도", middle: "가운데", extra_legroom: "엑스트라 레그룸", front_preferred: "프론트 존 (전방 선호좌석)",
  exit_row: "비상구 열", bassinet: "요람 앞 좌석", first_rows_of_aircraft: "기체 앞쪽 5열",
  lav: "화장실 가까움(80점↑)", exit: "출입문 가까움(80점↑)", quiet: "엔진 소음 적음(80점↑)", loud: "엔진 소음 큼(30점↓)", bulkhead: "벽 바로 뒤 좌석", extra_legroom_label: "",
  pet_designated: "반려동물 지정", disabled_designated: "장애인 지정", restricted_seat: "이용제한석",
  exit_row_requirements: "비상구 좌석 조건",
};
const ZONE_LABEL = { front: "앞쪽", middle: "중간", back: "뒤쪽" };
const HIGHLIGHTS = [
  ["none", "강조 없음"], ["s:lav"], ["s:exit"], ["s:quiet"], ["s:loud"], ["t:bassinet"], ["r:disabled_designated"], ["t:bulkhead"],
  ["t:extra_legroom", "엑스트라 레그룸(항공사 지정)"], ["t:front_preferred"], ["t:exit_row"], ["r:pet_designated"], ["r:restricted_seat"],
];
const FAC = { lavatory: ["화장실", "lav"], lavatory_accessible: ["장애인 화장실", "lav"], galley: ["갤리", "gal"],
  exit: ["출입문", "exit"], overwing_exit: ["비상구", "ow"], bassinet: ["요람", "bas"] };

const D = window.SEAT_DATA;
const byId = Object.fromEntries(D.layouts.map((l) => [l.id, l]));
const state = { id: null, seat: null, hl: "party", size: 1, cabinClass: "Y", pattern: null, sameRow: false, splitDecks: false, party: null,
  chosen: null, preferences: [], recipients: {}, order: [], showingResult: false, alternative: null };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function decode(seat) {
  const [z, t, r] = seat;
  const traits = {}, restrictions = {};
  TRAITS.forEach((n, i) => (traits[n] = Boolean(t & (1 << i))));
  RESTRICTIONS.forEach((n, i) => { if (r & (1 << i)) restrictions[n] = true; });
  return { zone: ZONES[z], traits, restrictions: Object.keys(restrictions).length ? restrictions : null,
    lavScore: seat[3], exitScore: seat[4], lavRows: seat[5], exitRows: seat[6], quietScore: seat[7], engineRows: seat[8] };
}
function matches(seat, hl) {
  if (hl === "none" || !seat) return false;
  const [kind, name] = hl.split(":");
  if (kind === "s") {
    if (name === "loud") return seat[7] != null && seat[7] <= 30;
    return ({ lav: seat[3], exit: seat[4], quiet: seat[7] }[name] ?? -1) >= 80;
  }
  return kind === "t" ? hasSeatTrait(seat, name) : hasSeatRestriction(seat, name);
}
const countsText = (v) => Object.entries(v.counts).map(([c, x]) => `${c} ${x.generated}/${x.expected}`).join(" · ");

function renderTally() {
  const ok = D.layouts.filter((l) => l.validation.status === "ok").length;
  $("tally").innerHTML = `<span>배치 <b>${D.layouts.length}</b></span><span>좌석 수 일치 <b>${ok}</b></span><span>검토 필요 <b>${D.layouts.length - ok}</b></span>`;
  $("src").innerHTML = "출처: " + D.airlines.map((a) =>
    `<a href="${esc(a.source)}" target="_blank" rel="noopener">${esc(a.name)}</a> (수집일 ${esc(a.collected_at)})`).join(" · ");
}

function renderList() {
  const groups = {};
  D.layouts.forEach((l) => (groups[`${l.airline} · ${l.layout.aircraft_type}`] ||= []).push(l));
  $("list").innerHTML = Object.entries(groups).map(([type, ls]) => `
    <h3>${esc(type)}</h3>
    ${ls.map((l) => `
      <button class="item" data-id="${l.id}" aria-current="${l.id === state.id}">
        <span class="t">${esc(l.title)}</span>
        <span class="pill ${l.validation.status === "ok" ? "ok" : "chk"}">${l.validation.status === "ok" ? "일치" : "검토"}</span>
        <span class="c">${esc(countsText(l.validation))}</span>
      </button>`).join("")}`).join("");
  $("pick").innerHTML = D.layouts.map((l) =>
    `<option value="${l.id}" ${l.id === state.id ? "selected" : ""}>${esc(l.airline)} ${esc(l.title)} · ${l.validation.status === "ok" ? "일치" : "검토 필요"}</option>`).join("");
}

function renderHead(l) {
  $("title").textContent = `${l.airline} ${l.title}`;
  $("meta").textContent = `${l.layout.airline_code} · ${l.layout.aircraft_type} · layout_version ${l.layout.layout_version}`;
  $("links").innerHTML = l.images.map((src, i) =>
    `<a href="${esc(src)}" target="_blank" rel="noopener">공식 배치도${l.images.length > 1 ? ` ${i + 1}층` : ""} ↗</a>`).join("") +
    `<a href="${esc(l.layout.source_reference)}" target="_blank" rel="noopener">원본 페이지 ↗</a>`;
  const v = l.validation;
  const box = $("issues");
  box.className = "issues " + (v.status === "ok" ? "ok" : "chk");
  const checked = v.image_checked
    ? `<div>공식 배치도 이미지로 확인해서 보정했어요: ${esc(v.correction_note || "")}</div>` : "";
  box.innerHTML = v.status === "ok"
    ? `<div>공식 좌석 수와 일치해요 (${esc(countsText(v))}). 바로 DB에 넣을 수 있어요.</div>${checked}`
    : `<div>공식 배치도 이미지와 비교가 필요해요 (생성/공식: ${esc(countsText(v))}).</div><ul>${v.issues.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${checked}`;
}

const SEAT_SYMBOLS = [
  ["pet_designated", 2, 1, '<path fill="currentColor" d="M8 9c2.5 0 5 2.6 5 4.2 0 2.6-3.1 1.4-5 .8-1.9.6-5 1.8-5-.8C3 11.6 5.5 9 8 9Z"/><ellipse cx="2.8" cy="7.5" rx="1.5" ry="2"/><ellipse cx="6" cy="4.3" rx="1.5" ry="2"/><ellipse cx="10" cy="4.3" rx="1.5" ry="2"/><ellipse cx="13.2" cy="7.5" rx="1.5" ry="2"/>'],
  ["disabled_designated", 2, 2, '<circle cx="7" cy="2.5" r="1.5"/><path d="M7 5v4h4l2 4h2M7 6h4M5 7.5a4 4 0 1 0 5 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'],
  ["extra_legroom", 1, 8, '<path d="M3 13 13 3M8 3h5v5M3 8v5h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'],
  ["front_preferred", 1, 16, '<path d="m3 8 5-5 5 5M3 13l5-5 5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'],
  ["bassinet", 1, 64, '<path d="M2 8h12v2a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V8Zm1 0V3h2a4 4 0 0 1 4 4v1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>'],
];

function seatSymbol([key, , , path]) {
  return `<svg class="seat-symbol" data-symbol="${key}" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">${path}</svg>`;
}

function renderChips(l) {
  const seats = Object.values(l.seats);
  const partyChip = state.party
    ? `<button class="chip" data-hl="party" aria-pressed="${state.hl === "party"}">${state.showingResult ? "추천 결과 강조" : "배치 후보 강조"}</button>`
    : "";
  $("chips").innerHTML = partyChip + HIGHLIGHTS.map(([key, label]) => {
    const name = key.split(":")[1];
    const n = key === "none" ? "" : `<span class="n">${seats.filter((s) => matches(s, key)).length}</span>`;
    return `<button class="chip" data-hl="${key}" aria-pressed="${state.hl === key}">${label || LABEL[name]}${n}</button>`;
  }).join("");
  const present = [...new Set(l.rows.map((r) => r[1]))];
  $("legend").innerHTML = present.map((c) =>
    `<span><i style="border-color: var(--cls-${c.toLowerCase()})"></i>${CLASS[c]} (${c})</span>`).join("") +
    `<span><i style="border-color: var(--sign); background: var(--sign)"></i>강조된 좌석</span>` +
    SEAT_SYMBOLS.map(symbol => `<span>${seatSymbol(symbol)} ${LABEL[symbol[0]]}</span>`).join("") +
    `<span><i style="border-color: var(--sign); background: var(--sign); border-radius: 2px"></i>열 번호 표시 = 비상구 열</span>` +
    `<span><b class="fac lav">화장실</b> <b class="fac gal">갤리</b> <b class="fac exit">출입문</b> <b class="fac ow">비상구</b> <b class="fac bas">요람</b> 공식 배치도 기준 위치 (출입문 점수는 하차용 앞쪽 문만 기준)</span>`;
}

// 열 사이에 시설(화장실·갤리·출입문·요람)을 왼쪽/가운데/오른쪽 칸으로 그린다
function facRow(list) {
  const cell = (side) => list.filter((f) => f[3] === side).map((f) => {
    const [name, c] = FAC[f[0]] || [f[0], ""]; return `<b class="fac ${c}">${name}</b>`; }).join("");
  return `<div class="facrow"><span></span><div class="facs"><span class="fl">${cell("L")}</span><span class="fc">${cell("C")}</span><span class="fr">${cell("R")}</span></div><span></span></div>`;
}

function renderCabin(l) {
  let html = `<div class="nose">▲ 기수</div><div class="fuselage">`;
  let prevClass = null, prevDeck = null;
  const facs = l.facilities || [];
  const partyHighlight = state.hl === "party" ? state.party : null;
  const hasHighlight = Boolean(partyHighlight) || (state.hl !== "party" && state.hl !== "none");
  // 2층 기체는 1층을 먼저 다 그리고 2층을 따로 그린다 (열 번호가 섞여 있어 번호순으로 그리면 층이 뒤섞인다)
  const twoDecks = l.rows.some((r) => r[3] === 2);
  const rows = [...l.rows].sort((a, b) => (a[3] || 1) - (b[3] || 1) || a[0] - b[0]);
  for (const [row, cls, groups, deck = 1] of rows) {
    if (twoDecks && deck !== prevDeck) {
      if (prevDeck !== null) html += `</div><div class="nose">▲ 기수 (2층)</div><div class="fuselage">`;
      html += `<div class="cls-label">${deck}층</div>`;
      prevDeck = deck; prevClass = null;
    }
    const onDeck = (f) => !twoDecks || (f[4] || 1) === deck;
    const before = facs.filter((f) => f[1] === null && f[2] === row && onDeck(f));
    if (before.length) html += facRow(before);
    if (cls !== prevClass) {
      html += `<div class="cls-label">${CLASS[cls]} · ${cls}</div>`;
      prevClass = cls;
    }
    const letters = groups.join("");
    const exit = [...letters].some((x) => l.seats[row + x] && matches(l.seats[row + x], "t:exit_row"));
    const rn = `<span class="rn${exit ? " exit" : ""}" ${exit ? 'title="비상구 열"' : ""}>${row}</span>`;
    html += `<div class="row">${rn}<div class="seats">${groups.map((g) => `<div class="grp">${[...g].map((x) => {
      // '.' 은 배치도 이미지에서 확인한 빈 자리(화장실·벽 등)
      if (x === ".") return `<span class="seat gap" data-c="${cls}" aria-hidden="true"></span>`;
      const id = row + x, s = l.seats[id];
      const hit = partyHighlight ? partyHighlight.eligible.has(id) : hasHighlight && matches(s, state.hl);
      const cls2 = hasHighlight ? (hit ? "hit" : "dim") : "";
      const restrictions = partyHighlight && cls === state.cabinClass && s?.[2]
        ? RESTRICTIONS.filter((_, i) => s[2] & (1 << i)).map(key => LABEL[key]).join(", ") : "";
      const hint = restrictions ? `${hit ? "이용 조건 확인" : "현재 추천 제외"} · ${restrictions}` : "";
      const symbols = SEAT_SYMBOLS.filter(([, field, mask]) => s?.[field] & mask);
      const description = [...symbols.map(([key]) => LABEL[key]), ...(hint ? [hint] : [])].join(" · ");
      const content = symbols.length ? `<span class="seat-letter">${x}</span><span class="seat-symbols">${symbols.map(seatSymbol).join("")}</span>` : x;
      return `<button class="seat ${cls2}${hint ? " party-excluded" : ""}${symbols.length ? " has-symbols" : ""}" data-c="${cls}" data-seat="${id}" aria-pressed="${state.seat === id}" aria-label="${esc([id, CLASS[cls], description].filter(Boolean).join(" · "))}"${description ? ` title="${esc(description)}"` : ""}>${content}</button>`;
    }).join("")}</div>`).join("")}</div>${rn}</div>`;
    const after = facs.filter((f) => f[1] === row && onDeck(f));
    if (after.length) html += facRow(after);
  }
  $("cabin").innerHTML = html + `</div>`;
}

function renderDetail(l) {
  const raw = l.seats[state.seat];
  if (!raw) { $("detail").innerHTML = `<p class="note">도면에서 좌석을 누르면 상세 정보가 나와요.</p>`; return; }
  const s = decode(raw);
  const cls = l.rows.find((r) => [...r[2].join("")].includes(state.seat.replace(/^\d+/, "")) && String(r[0]) === state.seat.match(/^\d+/)[0])[1];
  const pos = s.traits.window && s.traits.aisle ? "창가 · 복도" : s.traits.window ? "창가" : s.traits.aisle ? "복도" : "가운데";
  const target = cls === "Y" || cls === "V";
  const score = (v, rows) => !target ? `<span class="no">점수 대상 아님 (${CLASS[cls]})</span>` : v == null ? "정보 없음" : `<b>${v}점</b> <span class="no">(${rows}열 거리)</span>`;
  const lavNote = target && s.traits.lavatory_may_be_premium ? ` <span class="no">· 비즈니스 앞 화장실 기준 (항공사에 따라 비즈니스 전용일 수 있음)</span>` : "";
  const engine = !target ? `<span class="no">점수 대상 아님 (${CLASS[cls]})</span>` : s.quietScore == null ? "정보 없음"
    : `<b>${s.quietScore}점</b> <span class="no">(${s.engineRows == null ? "2층 · 엔진과 떨어져 있음" : s.engineRows < 0 ? `엔진보다 ${-s.engineRows}열 앞` : `엔진 옆·뒤 ${s.engineRows}열`}, 높을수록 조용함)</span>`;
  const facts = `<dt>화장실 근접</dt><dd>${score(s.lavScore, s.lavRows)}${lavNote}</dd><dt>출입문 근접</dt><dd>${score(s.exitScore, s.exitRows)}</dd>` +
    `<dt>엔진 소음</dt><dd>${engine}</dd>` +
    ["bassinet", "bulkhead", "extra_legroom", "front_preferred", "exit_row"]
    .map((n) => `<dt>${LABEL[n]}</dt><dd class="${s.traits[n] ? "yes" : "no"}">${s.traits[n] ? "예" : "아니요"}</dd>`).join("");
  const rest = s.restrictions ? Object.keys(s.restrictions).map((n) => LABEL[n]).join(", ") : "없음";
  const row = {
    seat_number: state.seat,
    zone: s.zone,
    traits: { cabin_class: cls, ...s.traits, zone: s.zone, lavatory_rows: s.lavRows, lavatory_score: s.lavScore,
              exit_door_rows: s.exitRows, exit_door_score: s.exitScore, engine_rows: s.engineRows, engine_quiet_score: s.quietScore },
    restrictions: s.restrictions,
  };
  const src = l.sources ? `<h3>출처</h3><dl class="facts">${[["facilities", "시설 위치"], ["bassinet", "요람"], ["disabled_designated", "장애인석"],
    ["extra_legroom", "레그룸"], ["front_preferred", "전방 선호"], ["engine_noise", "엔진 소음"]].map(([k, n]) => `<dt>${n}</dt><dd class="no">${esc(l.sources[k] || "-")}</dd>`).join("")}</dl>` : "";
  $("detail").innerHTML = `
    <div class="seatno"><b>${esc(state.seat)}</b><span>${CLASS[cls]} · ${pos} · ${ZONE_LABEL[s.zone]} 구역</span></div>
    <dl class="facts">${facts}<dt>이용 제한</dt><dd class="${s.restrictions ? "yes" : "no"}">${esc(rest)}</dd></dl>
    <div>
      <h3>seats 테이블에 들어갈 값</h3>
      <div class="dbrow"><button class="copy" id="copy">복사</button><pre id="json">${esc(JSON.stringify(row, null, 2))}</pre></div>
    </div>
    ${src}
    <p class="note">근접 점수는 일반석·프리미엄석만 매겨요(비즈니스·일등석은 하차·화장실·공간이 이미 보장). 거리는 이코노미 열만 세요. 화장실은 광동체는 이코노미 구역 화장실만, 대한항공 협동체는 비즈니스 앞 화장실도 포함해요. 출입문 점수는 이코노미가 실제로 내리는 문 하나만 기준이에요. 협동체는 앞문, 광동체는 이코노미 구역 바로 앞 문이고, 그 문이 비즈니스 구역 안이면 이코노미 구역의 첫 문이에요. 뒷문·날개 위 비상구는 빼고, 이코노미 열만 세요. 바로 옆 열 100점, 한 열 멀어질 때마다 20점씩 깎여 5열 넘게 떨어지면 0점. layout_id 는 DB에 넣을 때 seat_layouts 의 번호로 정해져요.</p>`;
  $("copy").onclick = () => {
    const text = $("json").textContent;
    const done = () => { $("copy").textContent = "복사됨"; setTimeout(() => ($("copy").textContent = "복사"), 1500); };
    (navigator.clipboard?.writeText(text) || Promise.reject()).then(done).catch(() => {
      const r = document.createRange(); r.selectNodeContents($("json"));
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    });
  };
}

function renderParty(l) {
  const classes = ["Y", "V"].filter(cls => l.rows.some(row => row[1] === cls));
  if (!classes.includes(state.cabinClass)) state.cabinClass = classes[0];
  const decks = new Set(l.rows.filter(row => row[1] === state.cabinClass).map(row => row[3] ?? 1));
  const options = partyOptions(l, state.cabinClass, state.size, !state.splitDecks);
  if (!options.some(o => o.key === state.pattern)) {
    state.pattern = state.size === 1 ? options[0]?.key : null;
  }
  const chosen = options.find(o => o.key === state.pattern);
  state.chosen = chosen;
  const splitPattern = chosen?.pattern.length > 1;
  const sameRow = splitPattern ? partyMatch(chosen.blocks, chosen.pattern, { sameRow: true }) : chosen?.match;
  state.party = state.sameRow ? sameRow : chosen?.match;
  const preview = match => {
    const ids = new Set(match.example.flatMap(block => block.ids));
    const keys = new Set(match.example.map(block => block.row.joinKey));
    return l.rows.filter(r => keys.has(partyRowKey(r))).map(([row, , groups, deck]) =>
      `<div class="party-mini"><small>${deck === 2 ? "2층 " : ""}${row}열</small>${groups.map(g => `<span>${[...g].map(c =>
        `<b class="${ids.has(row + c) ? "chosen" : ""}">${c === "." ? "·" : esc(c)}</b>`).join("")}</span>`).join("")}</div>`).join("");
  };
  $("party").innerHTML = `<div class="party-controls">
    <label>몇 분이 탑승하시나요? <select id="party-size">${[1,2,3,4].map(n => `<option value="${n}" ${n === state.size ? "selected" : ""}>${n}명</option>`).join("")}</select></label>
    <label>좌석 등급 <select id="party-class">${classes.map(c => `<option value="${c}" ${c === state.cabinClass ? "selected" : ""}>${CLASS[c]}</option>`).join("")}</select></label>
    ${splitPattern ? `<label><input id="party-same" type="checkbox" ${state.sameRow ? "checked" : ""} ${!sameRow && !state.sameRow ? "disabled" : ""}>모두 같은 줄</label>` : ""}
    ${splitPattern && decks.size > 1 && !state.sameRow ? `<label><input id="party-split-decks" type="checkbox" ${state.splitDecks ? "checked" : ""}>층을 나눠 앉아도 괜찮아요</label>` : ""}
  </div>
  ${splitPattern && !sameRow ? '<p class="preference-limit">이 배치에서는 모두 같은 줄에 앉을 수 없어요.</p>' : ""}
  ${state.size > 1 && options.length ? `<p>어떻게 나눠 앉으실래요?</p><div class="party-cards">${options.map(o => `
    <button type="button" class="party-card" data-pattern="${o.key}" aria-pressed="${o.key === state.pattern}">${o.label}${preview(state.sameRow && o === chosen && sameRow ? sameRow : o.match)}</button>`).join("")}</div>` : ""}
  <p id="party-status" aria-live="polite"></p>`;
  renderPartyStatus(options.length > 0);
}

function renderPartyStatus(hasPatterns = true) {
  let message;
  if (state.hl !== "party") {
    message = state.hl === "none" ? "좌석도 강조를 껐습니다." : "좌석도에 선택한 특성을 강조했습니다.";
  } else if (state.showingResult) {
    message = "노란 좌석은 추천 조합에 포함될 수 있는 자리입니다. 실제로 함께 앉을 수 있는 조합은 예시를 확인해 주세요.";
  } else if (state.party) {
    message = "노란 좌석은 선택한 배치에 포함될 수 있는 자리입니다.";
  } else if (state.chosen && state.sameRow) {
    message = "다른 배치를 고르거나 ‘모두 같은 줄’을 해제해 주세요.";
  } else {
    message = hasPatterns ? "배치 카드를 고르면 도면에 후보가 표시됩니다." : "이 등급에서 조건에 맞는 좌석 배치가 없습니다.";
  }
  $("party-status").textContent = `${message} 좌석도 기준이며 예약 가능 여부는 확인하지 않습니다.`;
}

function resetPartyPreferences() {
  state.preferences = [];
  state.recipients = {};
  state.order = [];
}

function partyLocation() {
  return { sameRow: state.sameRow, sameDeck: !state.splitDecks };
}

function updateParty(l = byId[state.id], { alternative = null, highlight = "party" } = {}) {
  if (state.showingResult || highlight === "none") state.seat = null;
  state.hl = highlight;
  state.showingResult = false;
  state.alternative = alternative;
  renderParty(l);
  if (!state.party?.eligible.has(state.seat)) state.seat = null;
  renderPreferences(l);
  renderChips(l);
  renderCabin(l);
  renderDetail(l);
}

function renderPreferences(l) {
  const panel = $("party-preferences");
  if (!state.chosen || !state.party) { panel.innerHTML = ""; return; }
  const blocks = partyBlocks(l, state.cabinClass, state.size, true);
  const classSeats = l.rows.filter(row => row[1] === state.cabinClass)
    .flatMap(([row, , groups]) => [...groups.join("")].map(letter => l.seats[row + letter]))
    .filter(seat => seat && !(seat[2] & 4));
  const options = Object.entries(PARTY_PREFERENCES).filter(([key]) =>
    classSeats.some(seat => partySeatMatches(seat, key)));
  const fixedRequests = Array.from({ length: state.size }, (_, person) =>
    state.preferences.filter(key => FIXED_PARTY_PREFERENCES.has(key) && state.recipients[key].includes(person)));
  const unavailable = new Set(options.filter(([key]) => {
    const recipients = state.recipients[key];
    const groups = recipients?.length ? [recipients] : fixedRequests.map((_, person) => [person]);
    return !groups.some(people => {
      const requested = fixedRequests.map((keys, person) => people.includes(person) && !keys.includes(key)
        ? [...keys, key] : keys);
      return matchPartyPassengers(l, blocks, state.chosen.pattern, requested, partyLocation(), true);
    });
  }).map(([key]) => key));
  const left = state.preferences.filter(key => !state.order.includes(key));
  panel.innerHTML = `<p><strong>더 필요한 조건이 있나요?</strong> 여러 개 선택할 수 있어요.</p>
    <div class="party-controls">${options.map(([key, [label]]) => `<label>
      <input type="checkbox" data-pref="${key}" ${state.preferences.includes(key) ? "checked" : ""}>
      ${label}${unavailable.has(key) ? '<small class="preference-limit">현재 배치에서 충족 어려움</small>' : ""}</label>`).join("")}</div>
    ${state.size > 1 && state.preferences.length ? `<p><strong>어느 분에게 필요한 조건인가요?</strong> 조건마다 여러 명을 고를 수 있어요.</p>
      ${state.preferences.map(key => `<fieldset><legend>${PARTY_PREFERENCES[key][0]}</legend><div class="party-controls">
        ${Array.from({ length: state.size }, (_, person) => `<label>
          <input type="checkbox" data-recipient="${key}" value="${person}" ${state.recipients[key].includes(person) ? "checked" : ""}>
          승객 ${person + 1}</label>`).join("")}</div></fieldset>`).join("")}` : ""}
    ${state.preferences.length > 1 ? `<p><strong>조건이 충돌하면 무엇을 우선할까요?</strong> 중요한 순서대로 골라주세요.</p>
      ${state.order.length ? `<ol>${state.order.map(key => `<li>${PARTY_PREFERENCES[key][0]}</li>`).join("")}</ol>` : ""}
      <div class="party-controls">${left.map(key => `<button type="button" class="party-card" data-priority="${key}">${PARTY_PREFERENCES[key][0]}</button>`).join("")}
      <button type="button" id="party-reorder" class="party-card" ${state.order.length ? "" : "disabled"}>순서 다시 정하기</button></div>` : ""}
    <p>먼저 모든 조건을 만족하는 조합을 찾아요. 조건이 충돌하면 우선순위에 따라 가능한 대안을 보여드려요.</p>
    <button type="button" id="party-result" class="party-card" ${(state.preferences.length > 1 && left.length) || state.preferences.some(key => !state.recipients[key].length) ? "disabled" : ""}>${state.preferences.length ? "추천 조합 보기" : "이대로 볼래요"}</button>
    <button type="button" id="party-back" class="party-card" ${state.showingResult ? "" : "hidden"}>전체 후보 다시 보기</button>
    <p id="party-result-text" aria-live="polite" tabindex="-1"></p>
    ${state.alternative ? renderPartyAlternatives(state.alternative) : ""}`;
}

$("party-preferences").addEventListener("change", e => {
  if (e.target.name === "party-alternative" && state.alternative) {
    state.alternative.selected = Number(e.target.value);
    $("party-accept").disabled = false;
    return;
  }
  const recipient = e.target.dataset.recipient;
  if (recipient) {
    const person = Number(e.target.value);
    const others = state.recipients[recipient].filter(item => item !== person);
    state.recipients[recipient] = e.target.checked ? [...others, person] : others;
    updateParty();
    $("party-preferences").querySelector(`[data-recipient="${recipient}"][value="${person}"]`)?.focus();
    return;
  }
  const key = e.target.dataset.pref;
  if (!key) return;
  const old = state.preferences.filter(item => item !== key);
  state.preferences = e.target.checked ? [...old, key] : old;
  if (e.target.checked) state.recipients[key] = state.size === 1 ? [0] : [];
  else delete state.recipients[key];
  state.order = state.order.filter(item => state.preferences.includes(item));
  updateParty();
  $("party-preferences").querySelector(`[data-pref="${key}"]`)?.focus();
});

function describePartyConditions(requests, priorities) {
  return priorities.flatMap(key => {
    const people = requests.flatMap((keys, person) => keys.includes(key) ? [`승객 ${person + 1}`] : []);
    if (!people.length) return [];
    const label = PARTY_PREFERENCES[key][0];
    if (state.size === 1) return label;
    return `${label} (${people.join(", ")})`;
  }).join(" · ");
}

function omittedPartyConditions(requested, alternative, priorities) {
  const omitted = requested.map((keys, person) => keys.filter(key => !alternative[person].includes(key)));
  return describePartyConditions(omitted, priorities);
}

function renderPartyAlternatives({ choices, requested, priorities, selected }) {
  const summaries = choices.map((choice, i) => {
    const kept = describePartyConditions(choice, priorities);
    const omitted = omittedPartyConditions(requested, choice, priorities);
    const summary = `충족 ${esc(kept)}<br>양보 ${esc(omitted)}`;
    return choices.length === 1 ? `<p>${summary}</p>`
      : `<label><input type="radio" name="party-alternative" value="${i}" ${i === selected ? "checked" : ""}><span>${summary}</span></label>`;
  });
  return `<div class="party-alternatives" role="group" aria-label="추천 대안">${summaries.join("")}</div>
    <div class="party-controls">
      <button type="button" id="party-accept" class="party-card" ${selected == null ? "disabled" : ""}>예, 대안 보기</button>
      <button type="button" id="party-decline" class="party-card">아니요, 조건 다시 고르기</button>
    </div>`;
}

function showPartyResult(l, result = null, omitted = "") {
  state.alternative = null;
  state.hl = "party";
  state.showingResult = Boolean(result);
  if (result) state.party = result;
  state.seat = state.party.example[0].ids[0];
  renderPreferences(l);
  const message = $("party-result-text");
  if (result) {
    const mixedDecks = new Set(result.example.map(block => block.row.deck)).size > 1;
    const groups = result.example.map(block => {
      const seats = block.ids.map((seat, i) =>
        state.size === 1 ? seat : `승객 ${block.people[i] + 1} ${seat}`).join(" · ");
      return mixedDecks ? `${block.row.deck}층 ${seats}` : seats;
    }).join(" / ");
    const summary = result.eligible.size > state.size
      ? `조건에 맞는 조합에 포함된 좌석 ${result.eligible.size}개. 배치 예시 ${groups}.`
      : `추천 조합 ${groups}.`;
    message.textContent = omitted.length
      ? `대안 결과입니다. 이번 추천에서 제외한 조건은 ${omitted}입니다. ${summary}`
      : summary;
  } else {
    message.textContent = "현재 도면에 선택한 배치의 후보를 표시했습니다.";
  }
  renderPartyStatus();
  renderChips(l);
  renderCabin(l);
  renderDetail(l);
  const selectedSeat = $("cabin").querySelector('.seat[aria-pressed="true"]');
  selectedSeat?.scrollIntoView({ block: "center", inline: "nearest" });
  selectedSeat?.focus({ preventScroll: true });
}

$("party-preferences").addEventListener("click", e => {
  const { id, dataset } = e.target;
  if (dataset.priority) {
    state.order.push(dataset.priority);
    renderPreferences(byId[state.id]);
    ($("party-preferences").querySelector("[data-priority]") || $("party-result")).focus();
  } else if (id === "party-reorder" || id === "party-back") {
    if (id === "party-reorder") state.order = [];
    updateParty();
  } else if (id === "party-accept" && state.alternative) {
    const { choices, requested, priorities, selected } = state.alternative;
    if (selected == null) return;
    const l = byId[state.id];
    const blocks = partyBlocks(l, state.cabinClass, state.size, true);
    const result = matchPartyPassengers(l, blocks, state.chosen.pattern, choices[selected], partyLocation());
    const omitted = omittedPartyConditions(requested, choices[selected], priorities);
    showPartyResult(l, result, omitted);
  } else if (id === "party-decline" && state.alternative) {
    const { requested, choices, selected } = state.alternative;
    const firstOmitted = requested.flatMap((keys, person) => keys.filter(key =>
      !choices[selected ?? 0][person].includes(key)))[0];
    updateParty();
    $("party-result-text").textContent = "조건을 바꾼 뒤 다시 추천을 받아보세요.";
    $("party-preferences").querySelector(`[data-pref="${firstOmitted}"]`)?.focus();
  } else if (id === "party-result") {
    const l = byId[state.id];
    const { pattern } = state.chosen;
    const priorities = state.preferences.length > 1 ? state.order : state.preferences;
    if (priorities.length !== state.preferences.length || priorities.some(key => !state.recipients[key].length)) return;
    if (!priorities.length) {
      showPartyResult(l);
      return;
    }
    const passengers = Array.from({ length: state.size }, (_, person) =>
      priorities.filter(key => state.recipients[key].includes(person)));
    const blocks = partyBlocks(l, state.cabinClass, state.size, true);
    const { result, alternatives } = recommendParty(l, blocks, pattern, priorities, passengers, partyLocation());
    if (result) {
      showPartyResult(l, result);
      return;
    }
    const alternative = alternatives.length ? {
      choices: alternatives, requested: passengers, priorities, selected: alternatives.length === 1 ? 0 : null,
    } : null;
    updateParty(l, { alternative, highlight: "none" });
    const message = $("party-result-text");
    message.textContent = alternative
      ? `이 배치에서 모든 조건을 충족하는 조합이 없어요. ${alternatives.length > 1 ? "조건을 충족할 승객을 고르면 대안을 볼 수 있어요." : "아래 조건으로 대안을 볼까요?"}`
      : "이 배치에서 추천할 수 있는 조합이 없어요. 조건이나 앉는 방식을 다시 골라주세요.";
    message.focus();
  }
});

function select(id) {
  const l = byId[id] || byId["ke-a321neo-neo-182"] || D.layouts[0];
  if (state.id !== l.id) {
    state.pattern = null;
    state.sameRow = false;
    state.splitDecks = false;
    state.seat = null;
    resetPartyPreferences();
  }
  state.id = l.id;
  renderList(); renderHead(l); updateParty(l);
  try { history.replaceState(null, "", "#" + l.id); } catch (e) {}
}

document.addEventListener("click", (e) => {
  const card = e.target.closest(".party-card[data-pattern]");
  if (card) {
    state.pattern = card.dataset.pattern;
    updateParty(byId[state.id]);
    $("party").querySelector('[aria-pressed="true"]')?.focus();
    return;
  }
  const item = e.target.closest(".item");
  if (item) return select(item.dataset.id);
  const chip = e.target.closest(".chip");
  if (chip) {
    const l = byId[state.id];
    state.hl = chip.dataset.hl;
    renderPartyStatus(); renderChips(l); renderCabin(l);
    $("chips").querySelector('[aria-pressed="true"]')?.focus();
    return;
  }
  const seat = e.target.closest(".seat");
  if (seat) { state.seat = seat.dataset.seat; const l = byId[state.id]; renderCabin(l); renderDetail(l); }
});
$("pick").addEventListener("change", (e) => select(e.target.value));

$("party").addEventListener("change", e => {
  const { id, value, checked } = e.target;
  if (id === "party-same") state.sameRow = checked;
  if (id === "party-split-decks") state.splitDecks = checked;
  if (id === "party-size" || id === "party-class") {
    if (id === "party-size") state.size = Number(value);
    else state.cabinClass = value;
    state.pattern = null; state.sameRow = false;
    state.splitDecks = false;
    resetPartyPreferences();
  }
  updateParty(byId[state.id]);
  $(id)?.focus();
});

renderTally();
select(location.hash.slice(1));
