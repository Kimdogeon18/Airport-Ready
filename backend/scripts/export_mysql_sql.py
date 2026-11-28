"""
MySQL 에 한 번에 넣을 수 있는 SQL 파일(airport_ready_mysql.sql)을 만든다.
Alembic 최신 스키마, 공항 목록, 좌석 배치와 기체 등록번호를 내보낸다.

    python scripts/export_mysql_sql.py

MySQL Workbench 에서 File > Run SQL Script 로 열거나, 명령창에서
    mysql -u root -p < airport_ready_mysql.sql
로 실행한다. airport_ready 데이터베이스를 새로 만든다(이미 있으면 지우고 다시 만든다).

Python 으로 직접 넣고 싶으면 이 파일 대신 `alembic upgrade head` + `python scripts/seed.py` 를 쓴다(README 참고).
"""
import json
import sys
from argparse import Namespace
from io import StringIO
from pathlib import Path

from alembic import command
from alembic.config import Config

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from scripts.seed import AIRPORTS, map_fields, read_aircraft_registrations, verified_seat_layouts  # noqa: E402

OUT = BACKEND / "airport_ready_mysql.sql"
SCHEMA_OUT = BACKEND / "schema_mysql.sql"
DB_NAME = "airport_ready"


def q(value) -> str:
    """MySQL 문자열 리터럴. None 은 NULL, dict/list 는 JSON 문자열."""
    if value is None:
        return "NULL"
    if isinstance(value, (dict, list)):
        value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    s = str(value).replace("\\", "\\\\").replace("'", "''").replace("\n", "\\n").replace("\r", "\\r")
    return f"'{s}'"


def mysql_schema():
    output = StringIO()
    config = Config(str(BACKEND / "alembic.ini"), output_buffer=output, cmd_opts=Namespace(x=["url=mysql+pymysql://"]))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    command.upgrade(config, "head", sql=True)
    return "\n".join(line.rstrip() for line in output.getvalue().splitlines()).strip()


def main():
    schema = mysql_schema()
    out = [
        "-- Airport Ready MySQL 초기 데이터베이스 (scripts/export_mysql_sql.py 로 생성)",
        "-- 실행: mysql -u root -p < airport_ready_mysql.sql   또는 Workbench > File > Run SQL Script",
        "SET NAMES utf8mb4;",
        f"DROP DATABASE IF EXISTS {DB_NAME};",
        f"CREATE DATABASE {DB_NAME} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;",
        f"USE {DB_NAME};",
        "",
        "-- ===== 스키마 (Alembic 기준, alembic_version 포함) =====",
        schema,
        "",
        "-- ===== 공항 =====",
    ]
    out += [f"INSERT INTO airports (airport_code, airport_name, timezone) VALUES ({q(c)}, {q(n)}, {q(tz)});"
            for c, n, tz in AIRPORTS]

    out.append("\n-- ===== 좌석 배치 / 좌석 =====")
    layout_ids = {}
    seat_total = 0
    for layout_id, item in enumerate(verified_seat_layouts(), start=1):
        info = item["seat_layout"]
        key = (info["airline_code"], info["aircraft_type"], info["layout_version"])
        if key in layout_ids:
            raise ValueError(f"좌석 배치가 중복돼요: {key}")
        layout_ids[key] = layout_id
        fields = map_fields(item)
        out.append(f"-- {' '.join(key)} ({len(item['seats'])}석)")
        out.append(
            "INSERT INTO seat_layouts (layout_id, airline_code, aircraft_type, layout_version, source_reference, "
            "facilities, data_sources, display_name, cabin_rows, engine_position) "
            f"VALUES ({layout_id}, {q(key[0])}, {q(key[1])}, {q(key[2])}, {q(info['source_reference'])}, "
            f"{q(item.get('facilities'))}, {q(item.get('sources'))}, {q(fields['display_name'])}, "
            f"{q(fields['cabin_rows'])}, {q(fields['engine_position'])});"
        )
        values = [
            f"({layout_id}, {q(seat['seat_number'])}, {q(seat['zone'])}, {q(seat['traits'])}, {q(seat['restrictions'])})"
            for seat in item["seats"]
        ]
        for offset in range(0, len(values), 200):
            out.append("INSERT INTO seats (layout_id, seat_number, zone, traits, restrictions) VALUES\n"
                       + ",\n".join(values[offset:offset + 200]) + ";")
        seat_total += len(item["seats"])

    out.append("\n-- ===== 기체 등록번호 =====")
    for registration, key, source, verified_on in read_aircraft_registrations():
        layout_id = layout_ids.get(key)
        if layout_id is None:
            print(f"  건너뜀: {registration} 의 좌석 배치({key}) 없음")
            continue
        out.append(
            "INSERT INTO aircraft_registrations (registration, airline_code, layout_id, source, verified_on) "
            f"VALUES ({q(registration)}, {q(key[0])}, {layout_id}, {q(source)}, {q(verified_on)});"
        )

    out.append(f"\n-- 확인용: 좌석 배치 {len(layout_ids)}개, 좌석 {seat_total}개")
    out.append("SELECT (SELECT COUNT(*) FROM seat_layouts) AS layouts, (SELECT COUNT(*) FROM seats) AS seats;")
    OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
    SCHEMA_OUT.write_text(schema + "\n", encoding="utf-8")
    print(f"{OUT.name}: {OUT.stat().st_size / 1024 / 1024:.1f} MB, 좌석 배치 {len(layout_ids)}개, 좌석 {seat_total}개")


if __name__ == "__main__":
    main()
