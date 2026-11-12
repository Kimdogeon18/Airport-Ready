"""
MySQL 에 한 번에 넣을 수 있는 SQL 파일(airport_ready_mysql.sql)을 만든다.
테이블 13개(schema_mysql.sql) + 공항 6개 + 좌석 배치 37개 + 좌석 10,096개가 들어간다.

    python scripts/export_mysql_sql.py

MySQL Workbench 에서 File > Run SQL Script 로 열거나, 명령창에서
    mysql -u root -p < airport_ready_mysql.sql
로 실행한다. airport_ready 데이터베이스를 새로 만든다(이미 있으면 지우고 다시 만든다).

Python 으로 직접 넣고 싶으면 이 파일 대신 `alembic upgrade head` + `python scripts/seed.py` 를 쓴다(README 참고).
"""
import json
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from scripts.seed import AIRPORTS, DATA_DIR, SEAT_SOURCES, map_fields  # noqa: E402

OUT = BACKEND / "airport_ready_mysql.sql"
DB_NAME = "airport_ready"


def q(value) -> str:
    """MySQL 문자열 리터럴. None 은 NULL, dict/list 는 JSON 문자열."""
    if value is None:
        return "NULL"
    if isinstance(value, (dict, list)):
        value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    s = str(value).replace("\\", "\\\\").replace("'", "''").replace("\n", "\\n").replace("\r", "\\r")
    return f"'{s}'"


def main():
    schema = (BACKEND / "schema_mysql.sql").read_text(encoding="utf-8-sig")
    out = [
        "-- Airport Ready MySQL 초기 데이터베이스 (scripts/export_mysql_sql.py 로 생성)",
        "-- 실행: mysql -u root -p < airport_ready_mysql.sql   또는 Workbench > File > Run SQL Script",
        "SET NAMES utf8mb4;",
        f"DROP DATABASE IF EXISTS {DB_NAME};",
        f"CREATE DATABASE {DB_NAME} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;",
        f"USE {DB_NAME};",
        "",
        "-- ===== 스키마 (Alembic 기준, alembic_version 포함) =====",
        schema.strip(),
        "",
        "-- ===== 공항 =====",
    ]
    out += [f"INSERT INTO airports (airport_code, airport_name, timezone) VALUES ({q(c)}, {q(n)}, {q(tz)});"
            for c, n, tz in AIRPORTS]

    out.append("\n-- ===== 좌석 배치 / 좌석 =====")
    layout_id = seat_total = 0
    for name in SEAT_SOURCES:
        data = json.loads((DATA_DIR / name / f"{name}_seats.json").read_text(encoding="utf-8"))
        for item in data["layouts"]:
            if item["validation"]["status"] != "ok":
                continue
            layout_id += 1
            info = item["seat_layout"]
            out.append(f"-- {info['airline_code']} {info['aircraft_type']} {info['layout_version']} ({len(item['seats'])}석)")
            m = map_fields(item)
            eng = "NULL" if m["engine_position"] is None else repr(float(m["engine_position"]))
            out.append(
                "INSERT INTO seat_layouts (layout_id, airline_code, aircraft_type, layout_version, source_reference, facilities, "
                "data_sources, display_name, cabin_rows, engine_position) "
                f"VALUES ({layout_id}, {q(info['airline_code'])}, {q(info['aircraft_type'])}, {q(info['layout_version'])}, "
                f"{q(info['source_reference'])}, {q(item.get('facilities'))}, {q(item.get('sources'))}, "
                f"{q(m['display_name'])}, {q(m['cabin_rows'])}, {eng});")
            values = [f"({layout_id}, {q(s['seat_number'])}, {q(s['zone'])}, {q(s['traits'])}, {q(s['restrictions'])})"
                      for s in item["seats"]]
            for i in range(0, len(values), 200):
                out.append("INSERT INTO seats (layout_id, seat_number, zone, traits, restrictions) VALUES\n"
                           + ",\n".join(values[i:i + 200]) + ";")
            seat_total += len(item["seats"])

    out.append("\n-- 확인용: 좌석 배치 37개, 좌석 10096개가 나와야 한다")
    out.append("SELECT (SELECT COUNT(*) FROM seat_layouts) AS layouts, (SELECT COUNT(*) FROM seats) AS seats;")
    OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"{OUT.name}: {OUT.stat().st_size / 1024 / 1024:.1f} MB, 좌석 배치 {layout_id}개, 좌석 {seat_total}개")


if __name__ == "__main__":
    main()
