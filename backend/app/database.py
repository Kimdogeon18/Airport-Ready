"""
DB 연결 설정. 팀원 모두 이 파일의 SessionLocal / get_db 를 사용한다.

FastAPI 라우터에서 사용 예:
    from fastapi import Depends
    from sqlalchemy.orm import Session
    from app.database import get_db

    @router.get("/api/airports")
    def list_airports(db: Session = Depends(get_db)):
        ...
"""
import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./airport_ready_dev.db")

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,  # 오래 쉬었다가 끊긴 MySQL 연결을 자동으로 다시 잡는다
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    """요청마다 세션을 열고 끝나면 닫는다 (FastAPI Depends 용)."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
