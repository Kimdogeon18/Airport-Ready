"""
수집한 항공사 좌석 배치도 설명문을 seat_layouts / seats 테이블 형식으로 변환한다.

입력: data/<항공사>/<항공사>_seatmaps_raw.json, data/<항공사>/seat_corrections.json
출력: data/<항공사>/<항공사>_seats.json  (배치별 seat_layout + seats 목록 + 검증 결과)
항공사 목록은 SOURCES 에 추가한다.

설명문에서 알 수 있는 것
- 등급별 열 범위와 좌석 배열(창문/복도 위치) → 좌석번호, 창가·복도·가운데
- 엑스트라 레그룸, 전방 선호좌석, 반려동물·장애인 지정좌석, 이용제한석, 유아용 요람
- 비상구·화장실·갤리 위치(열 기준) → 근처 좌석 표시

설명문만으로 알 수 없는 것 (이미지로 확인 필요)
- 일부 열에서 빠진 좌석(비상구·화장실 옆 등) → 공식 좌석 수와 다르면 count_mismatch 로 표시
- 엔진 위치(엔진 소음)
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES = ["koreanair", "airpremia", "trinity"]

CLASS_NAMES = {"일등석": "F", "프레스티지석": "C", "프리미엄석": "V", "일반석": "Y"}
SIZE_LABEL = {"F": "First", "C": "Prestige", "V": "Premium", "Y": "Economy"}


def parse_pattern(pattern):
    """'창문-ABC-복도-DEF-창문' → [['A','B','C'], ['D','E','F']]
    '창문-복도-DG-복도-창문' 처럼 창가 쪽이 비어 있으면 빈 묶음을 남겨 가운데 좌석이 창가로 잡히지 않게 한다."""
    return [list(re.sub(r"[^A-K]", "", part)) for part in pattern.split("복도")]


def seat_position(letter, groups):
    """창가·복도·가운데 판정. 한 좌석짜리 묶음은 창가이면서 복도 좌석일 수 있다."""
    for gi, g in enumerate(groups):
        if letter not in g:
            continue
        i = g.index(letter)
        window = (gi == 0 and i == 0) or (gi == len(groups) - 1 and i == len(g) - 1)
        aisle = (i == 0 and gi > 0) or (i == len(g) - 1 and gi < len(groups) - 1)
        return {"window": window, "aisle": aisle, "middle": not window and not aisle}
    return None


def parse_seat_list(text):
    """'29열 31열 A/D/E/F, 30열 A/B/C' / '41열 DEFG 전방' → {(29,'A'), ...}"""
    seats = set()
    for rows, letters in re.findall(r"((?:\d+열\s*)+)\s*([A-K](?:\s*[/,]?\s*[A-K])*)", text):
        letters = re.findall(r"[A-K]", letters)
        for r in re.findall(r"\d+", rows):
            for l in letters:
                seats.add((int(r), l))
    return seats


def segment(text, start_kw, stop_kws):
    """문장 안에서 start_kw 부터 다음 stop_kw 전까지 잘라낸다."""
    i = text.find(start_kw)
    if i < 0:
        return ""
    rest = text[i + len(start_kw):]
    ends = [rest.find(k) for k in stop_kws if rest.find(k) >= 0]
    return rest[: min(ends)] if ends else rest


def facility_rows(text, keyword):
    """'56열 ABC 뒤', '28열 앞' 같은 시설 위치를 (열, 앞/뒤) 목록으로 만든다."""
    found = []
    for sentence in text:
        if keyword not in sentence:
            continue
        for row, direction in re.findall(r"(\d+)열(?:\s*[A-K/]+)?\s*(앞|뒤|전방|후방)", sentence):
            found.append((int(row), "front" if direction in ("앞", "전방") else "back"))
    return found


def parse_layout(item, fix=None, airline_code="KE", image_base="https://www.koreanair.com", upper_rows=frozenset()):
    fix = fix or {}
    text = item["text"]
    joined = " ".join(text)
    issues = []

    # 1) 등급별 열 범위
    ranges = {}
    for s, e, cname in re.findall(r"(\d+)열부터 (\d+)열까지는 (일등석|프레스티지석|프리미엄석|일반석)", joined):
        ranges[CLASS_NAMES[cname]] = (int(s), int(e))
    if not ranges:
        m = re.search(r"(\d+)열부터 (\d+)열까지 있으며, 전부 일반석", joined)
        if m:
            ranges["Y"] = (int(m.group(1)), int(m.group(2)))

    # 2) 등급별 기본 배열
    patterns = {}
    for cname, pattern in re.findall(r"(일등석|프레스티지석|프리미엄석|일반석)(?: 구조는|은) 왼쪽부터 (창문[-A-Z복도]*창문)", joined):
        patterns.setdefault(CLASS_NAMES[cname], parse_pattern(pattern))

    # 3) 열마다 배열이 다른 경우 (지그재그 배열 등)
    row_patterns = {}
    for rows, pattern in re.findall(r"((?:\d+/)*\d+)열 : 왼쪽부터 (창문[-A-Z복도]*창문)", joined):
        for r in rows.split("/"):
            row_patterns[int(r)] = parse_pattern(pattern)
    for rows, pattern in re.findall(r"열\(([\d,\s열]+)\)은 왼쪽부터 (창문[-A-Z복도]*창문)", joined):
        for r in re.findall(r"\d+", rows):
            row_patterns[int(r)] = parse_pattern(pattern)
    listed_rows = set(row_patterns)
    # '단, 1열만 ...' 은 예외 열이라 나머지 열은 기본 배열을 따른다
    for r, pattern in re.findall(r"(\d+)열만 왼쪽부터 (창문[-A-Z복도]*창문)", joined):
        row_patterns[int(r)] = parse_pattern(pattern)

    # 4) 좌석 특성·제한 목록
    stop = ["일반석 전방", "입니다", "이며", "화장실"]
    legroom = parse_seat_list(segment(joined, "엑스트라 레그룸", stop))
    preferred = parse_seat_list(segment(joined, "전방 선호좌석", ["입니다", "화장실"]))
    pet = parse_seat_list(segment(joined, "반려동물 지정좌석", ["입니다", "장애인"]))
    disabled = parse_seat_list(segment(joined, "장애인좌석", ["입니다"]) or segment(joined, "장애인 좌석", ["입니다"]))
    restricted = parse_seat_list(segment(joined, "이용제한석", ["입니다"]))
    bassinet_text = segment(joined, "유아용 요람", ["반려동물", "장애인"])
    bassinet = parse_seat_list(bassinet_text)
    exit_front_rows = {int(r) for r in re.findall(r"(\d+)열 앞\s*쪽?\s*좌/우", joined)}
    exit_back_rows = {int(r) for r in re.findall(r"(\d+)열 뒤\s*쪽?\s*좌/우", joined)}
    lavatories = facility_rows(text, "화장실")
    galleys = facility_rows(text, "갤리")

    # 4-1) 공식 이미지로 확인한 보정값 (seat_corrections.json)
    for cls, rows in fix.get("class_rows", {}).items():
        ranges[cls] = (min(rows), max(rows))
    for cls, pattern in fix.get("class_patterns", {}).items():
        patterns[cls] = parse_pattern(pattern)
    for r, pattern in fix.get("row_groups", {}).items():
        row_patterns[int(r)] = parse_pattern(pattern)
    missing = set(fix.get("missing", []))

    # 5) 좌석 생성
    all_rows = sorted({r for s, e in ranges.values() for r in range(s, e + 1)})
    first_row, last_row = (all_rows[0], all_rows[-1]) if all_rows else (0, 0)

    def class_rows(cls, start, end):
        rows = list(range(start, end + 1))
        listed = [r for r in rows if r in listed_rows]
        if cls in fix.get("class_rows", {}):
            return sorted(fix["class_rows"][cls]), listed
        # 열별 배열이 명시된 등급은 명시된 열만 존재한다(예: 13열 없음)
        return (listed or rows), listed

    # 비상구 열: 'N열 앞 좌/우' 는 N열, 'N열 뒤 좌/우' 는 같은 층에서 N열 바로 다음 열이 비상구(문)에 바로 닿는 열이다
    existing = sorted({r for c, (s, e) in ranges.items() for r in class_rows(c, s, e)[0]})
    deck = lambda r: 2 if r in upper_rows else 1
    exit_rows = set(exit_front_rows)
    for n in exit_back_rows:
        after = [r for r in existing if r > n and deck(r) == deck(n)]
        if after:
            exit_rows.add(after[0])

    seats = []
    cabin_rows = []  # 화면 표시용: 열마다 복도로 나뉜 좌석 묶음
    for cls, (start, end) in ranges.items():
        rows, listed = class_rows(cls, start, end)
        base = patterns.get(cls)
        if not base and not listed:
            issues.append(f"{cls} 등급 배열 정보 없음")
            continue
        n = len(rows)
        for idx, row in enumerate(rows):
            groups = row_patterns.get(row, base)
            zone = "front" if idx < n / 3 else ("middle" if idx < 2 * n / 3 else "back")
            # 없는 좌석은 화면에서도 빈칸으로 남기도록 '.'으로 표시한다
            cabin_rows.append({"row": row, "cabin_class": cls,
                               "groups": ["".join(l if f"{row}{l}" not in missing else "." for l in g) for g in groups]})
            for letter in [l for g in groups for l in g if f"{row}{l}" not in missing]:
                key = (row, letter)
                # 비상구는 동체 양옆에 있으므로 비상구 열 좌석은 창가 쪽 묶음만 해당한다
                nonempty = [g for g in groups if g]
                exit_seat = row in exit_rows and (letter in nonempty[0] or letter in nonempty[-1])
                traits = {
                    "cabin_class": cls,
                    **seat_position(letter, groups),
                    "zone": zone,
                    "extra_legroom": key in legroom,
                    "front_preferred": key in preferred,
                    "exit_row": exit_seat,
                    "bassinet": key in bassinet,
                    "first_rows_of_aircraft": row - first_row < 5,
                }
                restrictions = {}
                if key in pet:
                    restrictions["pet_designated"] = True
                if key in disabled:
                    restrictions["disabled_designated"] = True
                if key in restricted:
                    restrictions["restricted_seat"] = True
                # 비상구 좌석 이용 조건(연령·비상시 협조 등)은 등급과 상관없이 비상구 열 좌석 모두에 적용된다
                if exit_seat:
                    restrictions["exit_row_requirements"] = True
                seats.append({
                    "seat_number": f"{row}{letter}",
                    "zone": zone,
                    "traits": traits,
                    "restrictions": restrictions or None,
                })

    # 6) 공식 좌석 수와 비교
    counts = {}
    for cls, detail in item["sizes"].items():
        m = re.search(r"(\d+)\s*Seats", detail)
        official = int(m.group(1)) if m else None
        # 공식 표기와 배치도 이미지가 서로 다르면 이미지에서 센 좌석 수를 기준으로 삼는다
        expected = fix.get("image_counts", {}).get(cls, official)
        generated = sum(1 for s in seats if s["traits"]["cabin_class"] == cls)
        counts[cls] = {"expected": expected, "generated": generated, "official": official}
        if expected is not None and expected != generated:
            issues.append(f"{cls} 좌석 수 불일치: 공식 {expected}석, 생성 {generated}석")

    tail = item["variant"].split("/", 1)[1]
    return {
        "seat_layout": {
            "airline_code": airline_code,
            # collect_koreanair.js 결과에는 aircraft 가 없으므로 탭 이름에서 기종을 가져온다
            "aircraft_type": item.get("aircraft") or item["title"].split(" (")[0],
            "layout_version": tail,
            "source_reference": item.get("source_url")
            or f"https://www.koreanair.com/contents/plan-your-travel/in-flight-experience/fleet/{item['variant']}/seat-map",
        },
        "title": item["title"],
        "seat_images": [image_base + p for p in item["images"]],
        "validation": {"status": "ok" if not issues else "needs_review", "counts": counts, "issues": issues,
                       "image_checked": bool(fix), "correction_note": fix.get("note")},
        "cabin_rows": sorted(cabin_rows, key=lambda r: r["row"]),
        "seats": seats,
    }


# 2층 객실 열 (거리는 같은 층 안에서만 계산한다)
UPPER_DECK = {
    "koreanair:b747/8i-368": set(range(16, 22)),
    "koreanair:a380/800-407": set(range(7, 24)),
    "koreanair:a380/800-495": set(range(7, 25)) | set(range(70, 84)),
}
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

    # 화장실은 실제로 걸어가는 거리라 비즈니스 구역 열도 센다(앞쪽 이코노미 승객은 비즈니스 앞 화장실을 쓴다).
    for s in layout["seats"]:
        row = int(re.match(r"\d+", s["seat_number"]).group())
        d = deck_of(row)
        lav_premium = False
        if row not in target_index[d]:
            lav = ext = None
        else:
            # 화장실도 이코노미급 열만 센다. 기내에서 비즈니스 구역 몇 줄 걷는 건 부담이 거의 없고 자리 위치가 중요하다.
            # 비즈니스 구역 앞 화장실은 항공사에 따라 상위 클래스 전용일 수 있어 lavatory_may_be_premium 으로 표시한다.
            i = target_index[d][row]
            def in_front_of_premium(f):
                return any(f["position"] < index[d][r] and class_of[r] not in TARGET_CLASSES for r in rows_by_deck[d])
            # 광동체는 이코노미와 비즈니스 구역 사이가 막혀 있어 비즈니스 쪽 화장실을 못 쓴다.
            # 대한항공 협동체만 비즈니스 앞 화장실을 이코노미 승객도 쓸 수 있다고 본다.
            # 거리가 같으면 이코노미 쪽 화장실을 우선한다.
            lavs = [(abs(i - target_position(f)), in_front_of_premium(f)) for f in facilities
                    if f["type"] in ("lavatory", "lavatory_accessible") and f["deck"] == d and target_position(f) is not None
                    and (premium_lav_allowed or not in_front_of_premium(f))]
            if lavs:
                dist, lav_premium = min(lavs)
                lav = round(dist, 1)
            else:
                lav = None
            # 하차는 탑승교가 붙는 왼쪽 앞쪽 문 하나로 한다. 앞문(L1)은 상위 클래스용이고,
            # 각 등급은 자기 구역 바로 앞(또는 구역 안 첫) 문으로 내린다. 뒷문·중간 문은 점수에 넣지 않는다.
            door = deplaning_door(d, class_of[row])
            ext = round(abs(target_index[d][row] - target_position(door)), 1) if door else None
        s["traits"].update({
            "lavatory_rows": lav, "lavatory_score": proximity_score(lav),
            "lavatory_may_be_premium": lav_premium,
            "exit_door_rows": ext, "exit_door_score": proximity_score(ext),
            "deck": d,
            "bulkhead": s["seat_number"] in bulkhead,
        })
        if use_image_bassinet:
            s["traits"]["bassinet"] = s["seat_number"] in image_bassinet

    # 엔진 소음: 1층 일반석·프리미엄석만. 2층(747·A380 윗층)은 엔진과 떨어져 있어 조용한 편으로 본다.
    eng = engine_position(layout["seat_layout"]["aircraft_type"], facilities)
    for s in layout["seats"]:
        row = int(re.match(r"\d+", s["seat_number"]).group())
        d = deck_of(row)
        rows_from = None
        if class_of[row] in TARGET_CLASSES and eng is not None:
            rows_from = None if d != 1 else round(index[1][row] - eng, 1)
        s["traits"]["engine_rows"] = rows_from
        s["traits"]["engine_quiet_score"] = (
            engine_quiet_score(rows_from) if rows_from is not None
            else (90 if d == 2 and class_of[row] in TARGET_CLASSES else None))
    layout["engine_position"] = round(eng, 1) if eng is not None else None
    layout["facilities"] = [{k: v for k, v in f.items() if k != "near_letters"} for f in facilities]


def build(name):
    folder = ROOT / "data" / name
    raw = json.loads((folder / f"{name}_seatmaps_raw.json").read_text(encoding="utf-8"))
    corrections_path = folder / "seat_corrections.json"
    corrections = json.loads(corrections_path.read_text(encoding="utf-8")) if corrections_path.exists() else {}
    fac_path = folder / "facilities_detected.json"
    detected = json.loads(fac_path.read_text(encoding="utf-8")) if fac_path.exists() else {}
    airline_code = raw.get("airline_code", "KE")
    image_base = raw.get("image_base", "https://www.koreanair.com")
    layouts = [parse_layout(item, corrections.get(item["variant"]), airline_code, image_base,
                            upper_rows=UPPER_DECK.get(f"{name}:{item['variant']}", set())) for item in raw["layouts"]]
    for item, layout in zip(raw["layouts"], layouts):
        v = item["variant"]
        by_deck = {1: detected[v]["fac"]} if v in detected else {}
        if f"{v}@1f" in detected:
            by_deck = {1: detected[f"{v}@1f"]["fac"], 2: detected[f"{v}@2f"]["fac"]}
        # 대한항공은 요람 위치가 공식 설명문에 있으므로 설명문 값을 쓰고, 나머지는 이미지 아이콘을 쓴다
        apply_facilities(layout, by_deck, use_image_bassinet=(name != "koreanair"),
                         upper_rows=UPPER_DECK.get(f"{name}:{v}", set()))
        layout["sources"] = {
            "seats": "공식 좌석 배치도 이미지로 좌석 유무를 확인",
            "facilities": "공식 좌석 배치도 이미지의 화장실·갤리·출입문·요람 아이콘 위치",
            "bassinet": "공식 좌석 설명문" if name == "koreanair" else "공식 좌석 배치도 이미지의 요람 아이콘",
            "disabled_designated": "공식 좌석 설명문" if name == "koreanair" else "공식 좌석 배치도 이미지의 장애인·교통약자석 아이콘",
            "extra_legroom": "공식 좌석 설명문" if name == "koreanair" else
                             ("공식 배치도의 비상구 좌석 표시" if name == "airpremia" else "배치도 좌석 색 해석(공식 범례 없음)"),
            "front_preferred": "공식 좌석 설명문" if name == "koreanair" else
                               ("없음" if name == "airpremia" else "배치도 좌석 색 해석(공식 범례 없음)"),
            "engine_noise": "기종별 엔진 위치를 문·날개 위 비상구 위치로 근사(±2열 오차 가능), 엔진 앞쪽일수록 조용함",
        }
    out = {"airline_code": airline_code, "airline_name": raw.get("airline_name", "대한항공"),
           "source": raw["source"], "collected_at": raw["collected_at"], "layouts": layouts}
    (folder / f"{name}_seats.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    ok = [l for l in layouts if l["validation"]["status"] == "ok"]
    print(f"[{out['airline_name']}] 배치 {len(layouts)}개 변환, 좌석 수 일치 {len(ok)}개, 검토 필요 {len(layouts) - len(ok)}개\n")
    for l in layouts:
        v = l["validation"]
        mark = "OK " if v["status"] == "ok" else "CHK"
        counts = ", ".join(f"{c}:{x['generated']}/{x['expected']}" for c, x in v["counts"].items())
        print(f"[{mark}] {l['title']:<24} {counts}")
        for issue in v["issues"]:
            if "불일치" not in issue:
                print(f"       - {issue}")
    print()


def main():
    for name in SOURCES:
        build(name)


if __name__ == "__main__":
    main()
