"""
구글 로그인 (담당: 이윤성). Google Identity Services 의 ID 토큰을 받아 확인하고, 세션 쿠키로 로그인을 유지한다.

통합할 때 (main.py):
    from app.auth import router as auth_router
    app.include_router(auth_router)

다른 기능의 API 에서 로그인한 사용자가 필요할 때:
    from app.auth import current_user, optional_user
    @router.get("/api/trips")
    def my_trips(user: User = Depends(current_user)): ...      # 로그인 안 했으면 401
    def main_page(user: User | None = Depends(optional_user)): ...  # 로그인 안 해도 됨
"""
from .router import current_user, optional_user, router

__all__ = ["router", "current_user", "optional_user"]
