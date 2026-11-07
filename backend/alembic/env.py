"""
Alembic 마이그레이션 설정. 접속 주소는 .env 의 DATABASE_URL 을 쓴다 (app/database.py 와 같은 값).

    alembic upgrade head                # 최신 스키마로 맞추기
    alembic revision --autogenerate -m "설명"   # 모델 변경 후 마이그레이션 파일 만들기
    alembic upgrade head --sql          # 실행하지 않고 SQL만 출력 (오프라인 모드)
"""
import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import create_engine, pool

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import models  # noqa: E402,F401  모든 테이블을 metadata 에 등록
from app.database import DATABASE_URL, Base  # noqa: E402

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

# 'alembic -x url=...' 로 접속 주소를 임시로 바꿀 수 있다 (예: MySQL용 SQL 출력)
url = context.get_x_argument(as_dictionary=True).get("url", DATABASE_URL)


def run_migrations_offline() -> None:
    context.configure(url=url, target_metadata=target_metadata, literal_binds=True,
                      dialect_opts={"paramstyle": "named"})
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = create_engine(url, poolclass=pool.NullPool)
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata,
                          render_as_batch=connection.dialect.name == "sqlite")
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
