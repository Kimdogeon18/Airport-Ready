import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI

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


app = FastAPI(title="Airport Ready API", lifespan=lifespan)
app.include_router(auth_router)
app.include_router(notification_router)
app.include_router(departure.router)
app.include_router(flights.router)
app.include_router(airports.router)
app.include_router(seatmap_router)
app.include_router(trips_router)
app.include_router(ai_seats_router)  # 실험: Claude API 로 좌석 추천 계산
