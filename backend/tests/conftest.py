"""테스트 공통: 메모리 SQLite + 로그인·알림 API 를 붙인 앱. 실제 구글·카카오·메일 서버는 부르지 않는다."""
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.auth import router as auth_router  # noqa: E402
from app.auth import service  # noqa: E402
from app.database import Base, get_db  # noqa: E402
from app.notify.router import router as notify_router  # noqa: E402
from app.trips import router as trips_router  # noqa: E402

FAKE_GOOGLE = {
    "good-token": {"iss": "https://accounts.google.com", "sub": "1001", "email": "a@example.com",
                   "email_verified": True, "name": "테스트 사용자"},
    "renamed": {"iss": "accounts.google.com", "sub": "1001", "email": "a@example.com",
                "email_verified": True, "name": "이름 바뀜"},
    "unverified-email": {"iss": "accounts.google.com", "sub": "2002", "email": "b@example.com",
                         "email_verified": False, "name": "B"},
    "other-user": {"iss": "accounts.google.com", "sub": "3003", "email": "c@example.com",
                   "email_verified": True, "name": "C"},
}


@pytest.fixture()
def client(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Local = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def fake_verify(credential):
        if credential not in FAKE_GOOGLE:
            raise service.AuthError("bad token")
        return FAKE_GOOGLE[credential]

    monkeypatch.setattr(service, "verify_google_credential", fake_verify)
    app = FastAPI()
    app.include_router(auth_router)
    app.include_router(notify_router)
    app.include_router(trips_router)

    def db_override():
        db = Local()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = db_override
    c = TestClient(app)
    c.db = Local
    return c
