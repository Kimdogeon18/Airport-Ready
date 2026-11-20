"""
koreanair_seats.json 을 좌석 배치도 뷰어(viewer/index.html)가 읽는 압축 데이터(viewer/seat-data.js)로 만든다.

좌석 특성·제한은 비트 플래그로 줄여서 담는다. 순서는 뷰어의 TRAITS / RESTRICTIONS 와 같아야 한다.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES = ["koreanair", "airpremia", "trinity"]
OUT = ROOT / "viewer" / "seat-data.js"

TRAITS = ["window", "aisle", "middle", "extra_legroom", "front_preferred", "exit_row",
          "bassinet", "first_rows_of_aircraft", "bulkhead", "lavatory_may_be_premium"]
RESTRICTIONS = ["pet_designated", "disabled_designated", "restricted_seat", "exit_row_requirements"]
ZONES = {"front": 0, "middle": 1, "back": 2}


def flags(d, names):
    return sum(1 << i for i, n in enumerate(names) if d and d.get(n))


def main():
    layouts, airlines = [], []
    for name in SOURCES:
        src = json.loads((ROOT / "data" / name / f"{name}_seats.json").read_text(encoding="utf-8"))
        airlines.append({"code": src["airline_code"], "name": src["airline_name"],
                         "source": src["source"], "collected_at": src["collected_at"]})
        for l in src["layouts"]:
            # [구역, 특성 비트, 제한 비트, 화장실 점수, 출입문 점수, 화장실까지 열 수, 출입문까지 열 수,
            #  엔진 조용함 점수, 엔진과의 거리(열, 음수=엔진 앞)]
            seats = {s["seat_number"]: [ZONES[s["zone"]], flags(s["traits"], TRAITS), flags(s["restrictions"], RESTRICTIONS),
                                        s["traits"].get("lavatory_score"), s["traits"].get("exit_door_score"),
                                        s["traits"].get("lavatory_rows"), s["traits"].get("exit_door_rows"),
                                        s["traits"].get("engine_quiet_score"), s["traits"].get("engine_rows")]
                     for s in l["seats"]}
            sl = l["seat_layout"]
            deck_of_row = {int("".join(c for c in s["seat_number"] if c.isdigit())): s["traits"].get("deck", 1) for s in l["seats"]}
            layouts.append({
                "id": f"{sl['airline_code']}-{sl['aircraft_type']}-{sl['layout_version']}".lower(),
                "airline": src["airline_name"],
                "layout": sl,
                "title": l["title"],
                "images": l["seat_images"],
                "validation": l["validation"],
                # [열, 등급, 좌석 묶음, 층]
                "rows": [[r["row"], r["cabin_class"], r["groups"], deck_of_row.get(r["row"], 1)] for r in l["cabin_rows"]],
                "facilities": [[f["type"], f["after_row"], f["before_row"], f["side"], f["deck"]] for f in l.get("facilities", [])],
                "sources": l.get("sources"),
                "seats": seats,
            })
    data = {"airlines": airlines, "layouts": layouts}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("window.SEAT_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"{OUT.name}: {OUT.stat().st_size / 1024:.0f} KB, 배치 {len(layouts)}개")


if __name__ == "__main__":
    main()
