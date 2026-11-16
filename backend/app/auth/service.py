"""
로그인 처리 로직 (DB·구글 토큰). FastAPI 와 분리해 두어 테스트하기 쉽게 한다.

흐름
1. 화면(React)이 Google Identity Services 버튼으로 ID 토큰(JWT, "credential")을 받는다.
2. verify_google_credential: 구글 공개키로 서명·만료·발급자(iss)·대상(aud = 우리 클라이언트 ID)을 확인한다.
3. login_with_google: 토큰의 sub(구글 계정 고유번호)로 users 를 찾고 없으면 만든다. 이메일로 사용자를 합치지 않는다.
4. 세션 토큰(무작위 32바이트)을 만들어 원문은 쿠키로만 주고, DB 에는 SHA-256 해시만 저장한다.
"""
import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import settings
from app.models import User, UserSession

SESSION_DAYS = 14
GOOGLE_ISSUERS = {"accounts.google.com", "https://accounts.google.com"}


class AuthError(Exception):
    """로그인 실패(잘못된 토큰 등). 화면에는 401 로 알린다."""


class AuthConfigError(Exception):
    """서버 설정 문제(클라이언트 ID 없음 등). 화면에는 503 으로 알린다."""


def utcnow() -> datetime:
    # DB 의 DATETIME 은 시간대를 담지 않으므로 UTC 를 naive 로 저장한다 (README 규칙)
    return datetime.now(timezone.utc).replace(tzinfo=None)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def client_id() -> str:
    cid = settings.get("GOOGLE_CLIENT_ID")
    if not cid:
        raise AuthConfigError("GOOGLE_CLIENT_ID 가 설정되지 않았습니다 (backend/api.env)")
    return cid


def verify_google_credential(credential: str) -> dict:
    """구글 ID 토큰을 확인하고 claims(sub, email, name ...)를 돌려준다. 잘못되면 AuthError."""
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token

    cid = client_id()
    try:
        claims = id_token.verify_oauth2_token(credential, google_requests.Request(), cid)
    except ValueError as e:  # 서명·만료·aud 불일치 등
        raise AuthError(f"구글 토큰 확인 실패: {e}") from None
    if claims.get("iss") not in GOOGLE_ISSUERS:
        raise AuthError("구글이 발급한 토큰이 아닙니다")
    return claims


def login_with_google(db: Session, claims: dict) -> tuple[User, str]:
    """확인된 claims 로 사용자를 찾거나 만들고, 새 세션을 만든다. (user, 세션 토큰 원문)을 돌려준다."""
    sub = claims.get("sub")
    if not sub:
        raise AuthError("토큰에 sub 가 없습니다")
    user = db.scalar(select(User).where(User.google_sub == sub))
    if user is None:
        user = User(google_sub=sub, auth_provider="google")
        db.add(user)
    profile = {}
    if claims.get("email") and claims.get("email_verified", False):
        profile["email"] = claims["email"]
    if claims.get("name"):
        profile["name"] = claims["name"]
    user.update_profile(profile)
    db.flush()
    return user, new_session(db, user)


def new_session(db: Session, user: User) -> str:
    """세션을 만들고 커밋한다. 세션 토큰 원문(쿠키 값)을 돌려준다."""
    token = secrets.token_urlsafe(32)
    db.add(UserSession(user_id=user.user_id, token_hash=hash_token(token),
                       expires_at=utcnow() + timedelta(days=SESSION_DAYS)))
    db.commit()
    return token


def find_session(db: Session, token: str | None) -> UserSession | None:
    """쿠키의 세션 토큰으로 유효한 세션을 찾는다. 없거나 만료·해제됐으면 None."""
    if not token:
        return None
    s = db.scalar(select(UserSession).where(UserSession.token_hash == hash_token(token)))
    return s if s and s.is_valid(utcnow()) else None


def logout(db: Session, token: str | None) -> None:
    s = find_session(db, token)
    if s:
        s.revoke(utcnow())
        db.commit()
