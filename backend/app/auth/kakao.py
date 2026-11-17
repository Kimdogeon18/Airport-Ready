"""
카카오 로그인 (OAuth 2.0 인가 코드 방식). 로그인하면서 '카카오톡 메시지 전송(talk_message)' 동의를 같이 받아
카카오 로그인 사용자에게는 카카오톡 '나에게 보내기'로 알림을 보낸다.

흐름
1. /api/auth/kakao/login → 카카오 로그인 페이지로 이동 (state 쿠키로 위조 요청 방지)
2. 카카오가 /api/auth/kakao/callback?code=... 로 돌려보냄
3. code 를 토큰으로 바꾸고(kauth.kakao.com/oauth/token), 사용자 정보(kapi.kakao.com/v2/user/me)를 받는다
4. kakao_id 로 users 를 찾거나 만들고, 토큰은 kakao_tokens 에 저장, 세션 쿠키를 준다

필요한 설정 (backend/api.env): KAKAO_REST_API_KEY, KAKAO_REDIRECT_URI, (선택) KAKAO_CLIENT_SECRET, FRONTEND_URL
카카오 개발자 콘솔: 카카오 로그인 ON, Redirect URI 등록, 동의항목 '닉네임'·'카카오톡 메시지 전송'
"""
from datetime import timedelta
from urllib.parse import urlencode

import requests
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import settings
from app.models import KakaoToken, User

from .service import AuthConfigError, AuthError, utcnow

AUTHORIZE = "https://kauth.kakao.com/oauth/authorize"
TOKEN = "https://kauth.kakao.com/oauth/token"
ME = "https://kapi.kakao.com/v2/user/me"
SCOPES = "profile_nickname,talk_message"
TIMEOUT = 10


def _config() -> tuple[str, str]:
    key, redirect = settings.get("KAKAO_REST_API_KEY"), settings.get("KAKAO_REDIRECT_URI")
    if not key or not redirect:
        raise AuthConfigError("KAKAO_REST_API_KEY 와 KAKAO_REDIRECT_URI 가 필요합니다 (backend/api.env)")
    return key, redirect


def authorize_url(state: str) -> str:
    key, redirect = _config()
    return AUTHORIZE + "?" + urlencode({"response_type": "code", "client_id": key, "redirect_uri": redirect,
                                        "scope": SCOPES, "state": state})


def _post_token(data: dict) -> dict:
    key, redirect = _config()
    body = {"client_id": key, **data}
    if settings.get("KAKAO_CLIENT_SECRET"):
        body["client_secret"] = settings.get("KAKAO_CLIENT_SECRET")
    try:
        r = requests.post(TOKEN, data=body, timeout=TIMEOUT)
    except requests.RequestException as e:
        raise AuthError(f"카카오 연결 실패: {type(e).__name__}") from None
    if r.status_code != 200:
        # 오류 본문에는 토큰이 없지만 code 등은 남기지 않는다
        raise AuthError(f"카카오 토큰 요청 실패 ({r.status_code}): {r.json().get('error_code', r.json().get('error'))}")
    return r.json()


def exchange_code(code: str) -> dict:
    _, redirect = _config()
    return _post_token({"grant_type": "authorization_code", "redirect_uri": redirect, "code": code})


def refresh(token: KakaoToken) -> None:
    """액세스 토큰을 갱신한다(리프레시 토큰도 1달 미만 남으면 새로 온다)."""
    if not token.refresh_token:
        raise AuthError("카카오 리프레시 토큰이 없습니다. 다시 로그인해야 합니다")
    data = _post_token({"grant_type": "refresh_token", "refresh_token": token.refresh_token})
    _apply_tokens(token, data)


def _apply_tokens(token: KakaoToken, data: dict) -> None:
    now = utcnow()
    token.access_token = data["access_token"]
    token.access_expires_at = now + timedelta(seconds=int(data.get("expires_in", 21599)))
    if data.get("refresh_token"):
        token.refresh_token = data["refresh_token"]
        token.refresh_expires_at = now + timedelta(seconds=int(data.get("refresh_token_expires_in", 5183999)))
    if data.get("scope"):
        token.scopes = data["scope"]


def fetch_profile(access_token: str) -> dict:
    try:
        r = requests.get(ME, headers={"Authorization": f"Bearer {access_token}"}, timeout=TIMEOUT)
    except requests.RequestException as e:
        raise AuthError(f"카카오 연결 실패: {type(e).__name__}") from None
    if r.status_code != 200:
        raise AuthError(f"카카오 사용자 정보 요청 실패 ({r.status_code})")
    me = r.json()
    account = me.get("kakao_account") or {}
    nickname = (account.get("profile") or {}).get("nickname") or (me.get("properties") or {}).get("nickname")
    return {"id": str(me["id"]), "nickname": nickname}


def login_with_kakao(db: Session, tokens: dict, profile: dict) -> User:
    """카카오 회원번호로 사용자를 찾거나 만들고 토큰을 저장한다. 세션은 호출한 쪽에서 만든다."""
    user = db.scalar(select(User).where(User.kakao_id == profile["id"]))
    if user is None:
        user = User(kakao_id=profile["id"], auth_provider="kakao")
        db.add(user)
    if profile.get("nickname"):
        user.display_name = profile["nickname"]
    db.flush()
    token = user.kakao_token or KakaoToken(user_id=user.user_id, access_token="", access_expires_at=utcnow())
    _apply_tokens(token, tokens)
    if not token.scopes:
        token.scopes = SCOPES.replace(",", " ")
    user.kakao_token = token
    db.flush()
    return user


def valid_access_token(db: Session, token: KakaoToken) -> str:
    """보내기 직전에 쓸 액세스 토큰. 5분 안에 만료되면 갱신한다."""
    if token.access_expires_at <= utcnow() + timedelta(minutes=5):
        refresh(token)
        db.commit()
    return token.access_token
