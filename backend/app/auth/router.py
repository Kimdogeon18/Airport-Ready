"""
로그인 API (구글 · 카카오)

| 메서드 | 주소 | 하는 일 |
|---|---|---|
| POST | /api/auth/google | body {"credential": "<구글 ID 토큰>"} → 확인 후 로그인, 세션 쿠키 설정, 사용자 정보 반환 |
| GET  | /api/auth/kakao/login?next=/경로 | 카카오 로그인 페이지로 이동 |
| GET  | /api/auth/kakao/talk-consent | 로그인한 카카오 계정에 메시지 전송 추가 동의 요청 |
| GET  | /api/auth/kakao/callback | 카카오가 돌려보내는 주소. 로그인 또는 추가 동의 처리 후 화면으로 이동 |
| GET  | /api/auth/me     | 로그인한 사용자 정보 (안 했으면 401) |
| POST | /api/auth/logout | 세션 해제, 쿠키 삭제 |
| GET  | /api/auth/config | 화면에서 쓸 구글 클라이언트 ID, 카카오 로그인 가능 여부 (공개 값) |

세션 쿠키 ar_session: HttpOnly(자바스크립트로 못 읽음), SameSite=Lax, 14일.
HTTPS 프런트엔드에서는 Secure 를 자동으로 적용한다.
알림은 로그인 방식(auth_provider)에 따라 구글 → Gmail, 카카오 → 카카오톡으로 간다 (app/notify).
"""
import secrets
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlsplit

from fastapi import APIRouter, Cookie, Depends, HTTPException, Query, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import settings
from app.database import get_db
from app.models import User
from app.notify.senders import channel_for

from . import kakao, service

router = APIRouter(prefix="/api/auth", tags=["auth"])
COOKIE = "ar_session"
STATE_COOKIE = "ar_kakao_state"
TALK_STATE_PREFIX = "talk:"


class GoogleLoginIn(BaseModel):
    credential: str


class UserOut(BaseModel):
    user_id: int
    auth_provider: str
    email: str | None
    display_name: str | None
    notify_channel: str | None  # "email" · "kakao" · None(받을 수단 없음)


def _out(u: User) -> UserOut:
    return UserOut(user_id=u.user_id, auth_provider=u.auth_provider, email=u.email,
                   display_name=u.display_name, notify_channel=channel_for(u))


def _set_session(response: Response, token: str) -> None:
    response.set_cookie(COOKIE, token, max_age=service.SESSION_DAYS * 86400, httponly=True,
                        samesite="lax", secure=settings.secure_cookies(), path="/")


def optional_user(ar_session: str | None = Cookie(default=None), db: Session = Depends(get_db)) -> User | None:
    """로그인했으면 User, 아니면 None. 다른 기능의 API 에서 Depends 로 쓴다."""
    s = service.find_session(db, ar_session)
    return s.user if s else None


def current_user(user: User | None = Depends(optional_user)) -> User:
    """로그인이 꼭 필요한 API 용. 안 했으면 401."""
    if user is None:
        raise HTTPException(401, "로그인이 필요합니다")
    return user


@router.get("/config")
def config():
    return {"google_client_id": settings.get("GOOGLE_CLIENT_ID") or None,
            "kakao_login": bool(settings.get("KAKAO_REST_API_KEY") and settings.get("KAKAO_REDIRECT_URI"))}


@router.post("/google", response_model=UserOut)
def google_login(body: GoogleLoginIn, response: Response, db: Session = Depends(get_db)):
    try:
        claims = service.verify_google_credential(body.credential)
        user, token = service.login_with_google(db, claims)
    except service.AuthConfigError as e:
        raise HTTPException(503, str(e)) from None
    except service.AuthError as e:
        raise HTTPException(401, str(e)) from None
    _set_session(response, token)
    return _out(user)


def _safe_next(next_path: str | None) -> str:
    if not next_path or "\\" in next_path or any(ord(char) < 32 for char in next_path):
        return "/#login"
    if not next_path.startswith("/") or next_path.startswith("//"):
        return "/#login"
    return next_path


def _frontend(path: str) -> str:
    return settings.get("FRONTEND_URL", "http://localhost:5173").rstrip("/") + path


def _start_kakao(next_path: str, *, talk_user_id: int | None = None, force_login: bool = False):
    state = secrets.token_urlsafe(16)
    if talk_user_id is not None:
        state = f"{TALK_STATE_PREFIX}{talk_user_id}:{state}"
    try:
        url = kakao.authorize_url(state, request_talk=talk_user_id is not None, force_login=force_login)
    except service.AuthConfigError as e:
        raise HTTPException(503, str(e)) from None
    resp = RedirectResponse(url, status_code=302)
    resp.set_cookie(STATE_COOKIE, f"{state}.{quote(next_path, safe='')}", max_age=600, httponly=True, samesite="lax",
                    secure=settings.secure_cookies(), path="/api/auth/kakao")
    return resp


@router.get("/kakao/login")
def kakao_login(next: str | None = Query(default=None), switch_account: bool = False):
    return _start_kakao(_safe_next(next), force_login=switch_account)


@router.get("/kakao/talk-consent")
def kakao_talk_consent(user: User = Depends(current_user)):
    if user.auth_provider != "kakao" or not user.kakao_id:
        raise HTTPException(403, "카카오로 로그인한 계정만 카카오톡 알림을 연결할 수 있어요.")
    return _start_kakao("/#alerts", talk_user_id=user.user_id)


@router.get("/kakao/callback")
def kakao_callback(code: str | None = None, state: str | None = None, error: str | None = None,
                   ar_kakao_state: str | None = Cookie(default=None),
                   ar_session: str | None = Cookie(default=None), db: Session = Depends(get_db)):
    saved_state, _, next_path = (ar_kakao_state or "").partition(".")
    next_path = _safe_next(unquote(next_path))
    is_talk_consent = saved_state.startswith(TALK_STATE_PREFIX)

    def fail(reason: str):
        path = urlsplit(next_path)
        query = urlencode([*parse_qsl(path.query), ("login_error", reason)])
        resp = RedirectResponse(_frontend(path._replace(query=query).geturl()), status_code=302)
        resp.delete_cookie(STATE_COOKIE, path="/api/auth/kakao", secure=settings.secure_cookies(), httponly=True)
        return resp

    if error:
        return fail("카카오톡 알림 연결을 취소했어요" if is_talk_consent else "카카오 로그인을 취소했어요")
    if not code or not state or not saved_state or not secrets.compare_digest(state, saved_state):
        return fail("로그인 요청이 올바르지 않아요. 다시 시도해 주세요")
    consent_user = None
    if is_talk_consent:
        session = service.find_session(db, ar_session)
        if session is None or not saved_state.startswith(f"{TALK_STATE_PREFIX}{session.user_id}:"):
            return fail("카카오톡 알림을 연결하려면 다시 로그인해 주세요")
        consent_user = session.user

    session_token = None
    try:
        tokens = kakao.exchange_code(code)
        profile = kakao.fetch_profile(tokens["access_token"])
        if consent_user is not None:
            if profile["id"] != consent_user.kakao_id:
                return fail("Airport Ready에 로그인한 카카오 계정으로 동의해 주세요")
            if "talk_message" not in (tokens.get("scope") or "").split():
                return fail("카카오 동의 화면에서 카카오톡 메시지 전송을 선택해 주세요")
        user = kakao.login_with_kakao(db, tokens, profile)
        if consent_user is None:
            session_token = service.new_session(db, user)
        else:
            db.commit()
    except service.AuthConfigError as e:
        raise HTTPException(503, str(e)) from None
    except kakao.KakaoTokenError as e:
        if e.provider_code == "KOE010":
            return fail("카카오 로그인 설정 오류 (KOE010). 서버의 KAKAO_CLIENT_SECRET을 확인해 주세요.")
        if e.provider_code == "KOE006":
            return fail("카카오 로그인 설정 오류 (KOE006). 등록된 리다이렉트 URI를 확인해 주세요.")
        return fail("카카오 토큰 발급에 실패했어요. 다시 로그인해 주세요.")
    except service.AuthError:
        db.rollback()
        return fail("카카오 로그인에 실패했어요")
    resp = RedirectResponse(_frontend(next_path), status_code=302)
    resp.delete_cookie(STATE_COOKIE, path="/api/auth/kakao", secure=settings.secure_cookies(), httponly=True)
    if session_token:
        _set_session(resp, session_token)
    return resp


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return _out(user)


@router.post("/logout", status_code=204)
def logout(response: Response, ar_session: str | None = Cookie(default=None), db: Session = Depends(get_db)):
    service.logout(db, ar_session)
    response.delete_cookie(COOKIE, path="/", secure=settings.secure_cookies(), httponly=True)
