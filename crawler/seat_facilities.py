"""공식 좌석도 시설 위치와 객실 거리 점수를 계산한다."""

import re
from functools import cache

FACILITY_TYPES = {"lavatory", "lavatory_accessible", "galley", "exit", "bassinet"}
# 날개 위 창문형 비상구가 있는 단일 통로 기종. 객실 중간의 출구는 비상구라 하차용 출입문 점수에서 뺀다.
OVERWING_AIRCRAFT = ("B737", "A220", "A321neo")
# 앞문 하나로 모두 내리는 협동체
NARROWBODY_AIRCRAFT = ("B737", "A220", "A321")
# 점수를 매기는 등급: 일반석(Y)과 프리미엄석(V, 에어프레미아 와이드 프리미엄 포함)
TARGET_CLASSES = {"Y", "V"}


def proximity_score(rows_away):
    """바로 옆 열(0.5열 거리)이면 100점, 한 열 멀어질 때마다 20점씩 깎는다. 5.5열 이상이면 0점."""
    if rows_away is None:
        return None
    return max(0, min(100, round(100 - 20 * (rows_away - 0.5))))


# 엔진(날개) 위치 근사: 1층 문 위치를 기준으로 잡는다. (기준, 비율 t)
#  - "overwing": 날개 위 비상구 가운데에서 1.5열 앞 (협동체는 엔진이 날개 앞쪽 아래에 달림)
#  - (i, j, t): 앞에서 i번째 문과 j번째 문 사이를 t 만큼 간 위치 (문 번호는 0부터, 1층 출입문만)
# 일반적인 기체 도면 기준의 근사값이라 ±2열 정도 오차가 있을 수 있다.
ENGINE_REF = [
    ("B737", "overwing"), ("A321neo", "overwing"), ("A220", "overwing"),
    ("A321-200", (2, 2, 0.0, -1.5)),        # 세 번째 문(날개 위 비상구 42·43열)에서 1.5열 앞
    ("B787", (1, 2, 0.3, 0)),              # L2~L3 사이, L2 쪽
    ("B777-200", (1, 2, 0.3, 0)),
    ("B777-300", (2, 3, 0.1, 0)),          # 777-300/300ER 은 L3 가 날개 바로 앞
    ("A330", (1, 2, 0.45, 0)),
    ("A350", (1, 2, 0.35, 0)),
    ("A380", (0, 1, 0.6, 0)),              # 1층 데이터의 첫 문(M2)~다음 문(M3) 사이
    ("B747", (2, 3, 0.2, 0)),              # 안쪽 엔진이 L3 뒤
]
# 엔진과의 거리(열, 음수 = 엔진보다 앞) → 조용함 점수. 엔진 앞쪽이 가장 조용하고, 엔진 옆·뒤가 시끄럽다.
NOISE_CURVE = [(-8, 100), (-3, 70), (-1, 30), (0, 15), (3, 15), (8, 35), (15, 50)]


def engine_quiet_score(rows_from_engine):
    if rows_from_engine is None:
        return None
    x = rows_from_engine
    if x <= NOISE_CURVE[0][0]:
        return NOISE_CURVE[0][1]
    for (x0, y0), (x1, y1) in zip(NOISE_CURVE, NOISE_CURVE[1:]):
        if x <= x1:
            return round(y0 + (y1 - y0) * (x - x0) / (x1 - x0))
    return NOISE_CURVE[-1][1]


def engine_position(aircraft_type, facilities):
    """1층 객실 열 번호 기준(행 인덱스) 엔진 위치. 모르면 None."""
    ref = next((r for prefix, r in ENGINE_REF if aircraft_type.startswith(prefix)), None)
    if ref is None:
        return None
    on1 = [f for f in facilities if f["deck"] == 1 and f["position"] is not None]
    if ref == "overwing":
        ow = sorted({f["position"] for f in on1 if f["type"] == "overwing_exit"})
        return (sum(ow) / len(ow) - 1.5) if ow else None
    i, j, t, shift = ref
    doors = sorted({f["position"] for f in on1 if f["type"] in ("exit", "overwing_exit")})
    if len(doors) <= max(i, j):
        return None
    return doors[i] + (doors[j] - doors[i]) * t + shift


def parse_facilities(entries, deck):
    """'lavatory 56| L B' → {'type','after_row','before_row','side','deck','near_letters'}"""
    out = []
    for e in entries:
        parts = e.split(" ")
        if len(parts) < 3 or parts[0] not in FACILITY_TYPES:
            continue
        a, b = (parts[1].split("|") + [""])[:2]
        out.append({"type": parts[0], "after_row": int(a) if a.isdigit() else None,
                    "before_row": int(b) if b.isdigit() else None, "side": parts[2], "deck": deck,
                    "near_letters": parts[3] if len(parts) > 3 else ""})
    return out


def apply_facilities(layout, entries_by_deck, use_image_bassinet, upper_rows):
    """시설 위치를 붙이고, 좌석마다 화장실·출입문까지의 거리(열 수)와 근접 점수를 계산한다."""
    facilities = []
    for deck, entries in entries_by_deck.items():
        facilities += parse_facilities(entries, deck)
    # 같은 자리에 같은 종류가 여러 칸으로 잡힌 것은 하나로 합친다
    seen, uniq = set(), []
    for f in facilities:
        k = (f["type"], f["after_row"], f["before_row"], f["side"], f["deck"])
        if k not in seen:
            seen.add(k)
            uniq.append(f)
    facilities = uniq

    deck_of = lambda row: 2 if row in upper_rows else 1
    rows_by_deck = {}
    for r in layout["cabin_rows"]:
        rows_by_deck.setdefault(deck_of(r["row"]), []).append(r["row"])
    index = {d: {row: i for i, row in enumerate(rows)} for d, rows in rows_by_deck.items()}

    def position(f):
        idx = index.get(f["deck"], {})
        a, b = f["after_row"], f["before_row"]
        if a in idx and b in idx:
            return (idx[a] + idx[b]) / 2
        if b in idx:
            return idx[b] - 0.5
        if a in idx:
            return idx[a] + 0.5
        return None

    for f in facilities:
        f["position"] = position(f)
    # 단일 통로 기종의 객실 중간 출구는 날개 위 비상구(overwing_exit)로 구분한다
    if layout["seat_layout"]["aircraft_type"].startswith(OVERWING_AIRCRAFT):
        for f in facilities:
            if f["type"] == "exit" and f["after_row"] is not None and f["before_row"] is not None:
                f["type"] = "overwing_exit"

    # 벽 바로 뒤 좌석(bulkhead): 등급별 첫 열, 또는 바로 앞에 화장실·갤리가 있는 열의 같은 쪽 좌석 묶음
    bulkhead = set()
    first_of_class = {}
    for r in layout["cabin_rows"]:
        first_of_class.setdefault((r["cabin_class"], deck_of(r["row"])), r)
    for r in first_of_class.values():
        bulkhead |= {f"{r['row']}{x}" for g in r["groups"] for x in g if x != "."}
    rows_sorted = [r for r in layout["cabin_rows"]]
    for i, r in enumerate(rows_sorted):
        groups = [g for g in r["groups"] if g]
        walls = [f for f in facilities if f["type"] in ("lavatory", "lavatory_accessible", "galley")
                 and (f["before_row"] == r["row"] or (i > 0 and f["after_row"] == rows_sorted[i - 1]["row"]))]
        for f in walls:
            pick = groups[:1] if f["side"] == "L" else groups[-1:] if f["side"] == "R" else groups[1:-1] or groups
            bulkhead |= {f"{r['row']}{x}" for g in pick for x in g if x != "."}
        # 앞 열에 없던 좌석(빈 자리 바로 뒤)도 벽 바로 뒤 좌석이다
        if i > 0:
            prev = set("".join(rows_sorted[i - 1]["groups"]).replace(".", ""))
            bulkhead |= {f"{r['row']}{x}" for x in "".join(r["groups"]).replace(".", "") if x not in prev}

    # 요람: 이미지 아이콘 기준일 때는 아이콘 바로 뒤 열에서 아이콘과 같은 좌석 묶음을 요람 좌석으로 본다
    image_bassinet = set()
    if use_image_bassinet:
        groups_by_row = {r["row"]: r["groups"] for r in layout["cabin_rows"]}
        for f in facilities:
            if f["type"] == "bassinet" and f["before_row"] in groups_by_row and f["near_letters"]:
                letter = f["near_letters"][-1]
                for g in groups_by_row[f["before_row"]]:
                    if letter in g:
                        image_bassinet |= {f"{f['before_row']}{x}" for x in g if x != "."}

    # 점수는 주 고객인 일반석·프리미엄석(이코노미급)만 매긴다. 비즈니스·일등석은 하차·화장실·공간이 이미 보장된다.
    # 거리는 이코노미급 열만 세서 계산한다(비즈니스 승객은 먼저 내리므로 그 열 수는 세지 않는다).
    class_of = {r["row"]: r["cabin_class"] for r in layout["cabin_rows"]}
    target = {d: [row for row in rows if class_of[row] in TARGET_CLASSES] for d, rows in rows_by_deck.items()}
    target_index = {d: {row: i for i, row in enumerate(rows)} for d, rows in target.items()}

    def target_position(f):
        """시설 위치를 이코노미급 열 기준 위치로 바꾼다. 이코노미급 열보다 앞에 있으면 -0.5(첫 열 바로 앞)."""
        if f["position"] is None or not target.get(f["deck"]):
            return None
        full = index[f["deck"]]
        return sum(1 for row in target[f["deck"]] if full[row] < f["position"]) - 0.5

    narrowbody = layout["seat_layout"]["aircraft_type"].startswith(NARROWBODY_AIRCRAFT)
    premium_lav_allowed = narrowbody and layout["seat_layout"]["airline_code"] == "KE"

    @cache
    def deplaning_door(deck, cls):
        """그 등급이 내리는 문.
        - 협동체(B737·A220·A321): 앞문 하나로 모두 내린다.
        - 광동체: 그 등급 구역 바로 앞의 문. 그 문 뒤에 아직 비즈니스·일등석 열이 있으면(문이 상위 클래스 구역 안)
          이코노미는 자기 구역 안의 첫 문으로 내린다(예: 대한항공 777-300 은 L1·L2가 비즈니스 구역이라 L3).
        맨 뒷문(뒤에 좌석이 없는 문)은 하차에 쓰지 않는다."""
        first = index[deck][min(r for r in rows_by_deck[deck] if class_of[r] == cls)]
        doors, seen = [], set()
        for f in sorted((f for f in facilities if f["type"] == "exit" and f["deck"] == deck and f["position"] is not None),
                        key=lambda f: f["position"]):
            if f["position"] not in seen:
                seen.add(f["position"])
                doors.append(f)
        if not doors:
            return None
        if narrowbody:
            return doors[0]
        before = [f for f in doors if f["position"] < first]
        door = before[-1] if before else doors[0]
        premium_behind = any(door["position"] < index[deck][r] < first and class_of[r] not in TARGET_CLASSES
                             for r in rows_by_deck[deck])
        if premium_behind:
            inside = [f for f in doors if f["position"] > first and f["before_row"] is not None]
            if inside:
                door = inside[0]
        return door

    @cache
    def facility_distances(deck, row):
        # Distances depend on the row, so every seat in a row shares one calculation.
        if row not in target_index[deck]:
            return None, None, False

        row_position = target_index[deck][row]

        def in_front_of_premium(facility):
            return any(
                facility["position"] < index[deck][other] and class_of[other] not in TARGET_CLASSES
                for other in rows_by_deck[deck]
            )

        lavatories = []
        for facility in facilities:
            if facility["type"] not in ("lavatory", "lavatory_accessible") or facility["deck"] != deck:
                continue
            position = target_position(facility)
            if position is None:
                continue
            premium = in_front_of_premium(facility)
            if premium_lav_allowed or not premium:
                lavatories.append((abs(row_position - position), premium))
        # At equal distances, prefer a lavatory in the economy section.
        lavatory_distance, premium_lavatory = min(lavatories) if lavatories else (None, False)
        if lavatory_distance is not None:
            lavatory_distance = round(lavatory_distance, 1)

        door = deplaning_door(deck, class_of[row])
        exit_distance = round(abs(row_position - target_position(door)), 1) if door else None
        return lavatory_distance, exit_distance, premium_lavatory

    aircraft_type = layout["seat_layout"]["aircraft_type"]
    engine = engine_position(aircraft_type, facilities)
    for seat in layout["seats"]:
        seat_number = seat["seat_number"]
        row = int(re.match(r"\d+", seat_number).group())
        deck = deck_of(row)
        lavatory, exit_door, premium_lavatory = facility_distances(deck, row)
        traits = seat["traits"]
        traits.update({
            "lavatory_rows": lavatory, "lavatory_score": proximity_score(lavatory),
            "lavatory_may_be_premium": premium_lavatory,
            "exit_door_rows": exit_door, "exit_door_score": proximity_score(exit_door),
            "deck": deck, "bulkhead": seat_number in bulkhead,
        })
        if use_image_bassinet:
            traits["bassinet"] = seat_number in image_bassinet

        can_score_noise = class_of[row] in TARGET_CLASSES
        engine_rows = round(index[1][row] - engine, 1) if can_score_noise and deck == 1 and engine is not None else None
        traits["engine_rows"] = engine_rows
        traits["engine_quiet_score"] = (
            engine_quiet_score(engine_rows) if engine_rows is not None
            else (90 if deck == 2 and can_score_noise else None)
        )
    layout["engine_position"] = round(engine, 1) if engine is not None else None
    layout["facilities"] = [{k: v for k, v in f.items() if k != "near_letters"} for f in facilities]
