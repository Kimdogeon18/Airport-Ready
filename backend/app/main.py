import asyncio
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from . import settings
from .ai_seats import router as ai_seats_router
from .api import airports, departure, flights
from .auth import router as auth_router
from .notify.router import router as notification_router
from .notify.worker import check_flight_changes, notification_loop, send_due
from .seatmap import router as seatmap_router
from .trips import router as trips_router


@asynccontextmanager
async def lifespan(_app):
    tasks = [asyncio.create_task(notification_loop(action, interval)) for action, interval in (
        (send_due, 60), (check_flight_changes, 300),
    )]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(
    title="Airport Ready API", lifespan=lifespan,
    openapi_url=None if settings.secure_cookies() else "/openapi.json",
)


@app.middleware("http")
async def protect_api(request: Request, call_next):
    path = request.url.path
    if not path.startswith("/api/"):
        return await call_next(request)

    check_origin = request.method not in {"GET", "HEAD", "OPTIONS"} or path == "/api/auth/kakao/talk-consent"
    source = request.headers.get("origin")
    trusted_origins = {f"{request.url.scheme}://{request.url.netloc}"}
    frontend = urlsplit(settings.get("FRONTEND_URL", "http://localhost:5173"))
    if frontend.scheme in {"http", "https"} and frontend.netloc:
        trusted_origins.add(f"{frontend.scheme}://{frontend.netloc}")

    if check_origin and (request.headers.get("sec-fetch-site") == "cross-site"
                         or (source is not None and source not in trusted_origins)):
        response = JSONResponse({"detail": "다른 사이트에서 보낸 요청은 처리할 수 없어요."}, status_code=403)
    else:
        response = await call_next(request)

    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    if path.startswith(("/api/auth/", "/api/notifications", "/api/trips", "/api/departure/")):
        response.headers["Cache-Control"] = "no-store"
    return response


app.include_router(auth_router)
app.include_router(notification_router)
app.include_router(departure.router)
app.include_router(flights.router)
app.include_router(airports.router)
app.include_router(seatmap_router)
app.include_router(trips_router)
app.include_router(ai_seats_router)  # 좌석 추천 후보 3개 + Claude 추천 이유
