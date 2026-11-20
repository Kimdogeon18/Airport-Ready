"""
Airport Ready 데이터 모델 (중간보고서 Ⅱ-2.3.2 테이블 목록, Ⅲ-2.2 데이터 클래스 명세서 기준)

시각 저장 규칙
- DATETIME 컬럼은 모두 UTC 기준으로 저장한다 (MySQL DATETIME 은 시간대를 담지 않음).
- 화면에 보여줄 때는 airports.timezone 으로 현지 시각으로 바꾼다.
"""
from datetime import date, datetime, timezone

from sqlalchemy import (
    JSON, BigInteger, Boolean, CHAR, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

# MySQL 은 BIGINT, 로컬 테스트용 SQLite 는 INTEGER (SQLite 는 INTEGER PK 만 자동 증가)
BigId = BigInteger().with_variant(Integer(), "sqlite")
MYSQL_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}


# ---------------------------------------------------------------- 사용자·로그인

class User(Base):
    """사용자 (users)"""
    __tablename__ = "users"
    __table_args__ = MYSQL_ARGS

    user_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True, comment="서비스 사용자 번호")
    auth_provider: Mapped[str] = mapped_column(String(10), default="google", server_default="google",
                                               comment="로그인 방식 google·kakao. 알림 전달 방식(Gmail·카카오톡)도 이걸로 정한다")
    google_sub: Mapped[str | None] = mapped_column(String(255), unique=True, comment="검증된 구글 계정의 고유 sub (구글 로그인)")
    kakao_id: Mapped[str | None] = mapped_column(String(32), unique=True, comment="카카오 회원번호 (카카오 로그인)")
    email: Mapped[str | None] = mapped_column(String(254), comment="구글이 확인한 이메일. 표시·메일 알림용, 식별키로 쓰지 않음")
    display_name: Mapped[str | None] = mapped_column(String(100), comment="표시 이름")

    sessions: Mapped[list["UserSession"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    trips: Mapped[list["Trip"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    kakao_token: Mapped["KakaoToken | None"] = relationship(back_populates="user", cascade="all, delete-orphan")

    def update_profile(self, data: dict) -> None:
        """검증된 구글 토큰의 표시 정보만 갱신한다. sub 로 식별한 사용자를 이메일로 병합하지 않는다."""
        if "email" in data:
            self.email = data["email"]
        if "name" in data:
            self.display_name = data["name"]


class UserSession(Base):
    """로그인 세션 (user_sessions). 세션 토큰 원문은 저장하지 않고 SHA-256 해시만 저장한다."""
    __tablename__ = "user_sessions"
    __table_args__ = MYSQL_ARGS

    session_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True, comment="로그인 세션 번호")
    user_id: Mapped[int] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(CHAR(64), unique=True, comment="세션 토큰의 SHA-256 해시")
    expires_at: Mapped[datetime] = mapped_column(DateTime, comment="세션 만료시각 (UTC)")
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, comment="해제시각. NULL이면 해제되지 않음")

    user: Mapped[User] = relationship(back_populates="sessions")

    def is_valid(self, now: datetime) -> bool:
        return self.revoked_at is None and now < self.expires_at

    def revoke(self, now: datetime) -> None:
        if self.revoked_at is None:
            self.revoked_at = now


class KakaoToken(Base):
    """카카오 로그인 사용자의 카카오 토큰 (kakao_tokens). 카카오톡 '나에게 보내기' 알림에 쓴다.

    토큰은 비밀값이라 화면·로그로 내보내지 않는다. 사용자가 탈퇴하면 같이 지운다.
    """
    __tablename__ = "kakao_tokens"
    __table_args__ = MYSQL_ARGS

    user_id: Mapped[int] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True)
    access_token: Mapped[str] = mapped_column(Text)
    refresh_token: Mapped[str | None] = mapped_column(Text)
    access_expires_at: Mapped[datetime] = mapped_column(DateTime, comment="액세스 토큰 만료 (UTC, 보통 6시간)")
    refresh_expires_at: Mapped[datetime | None] = mapped_column(DateTime, comment="리프레시 토큰 만료 (UTC, 보통 2달)")
    scopes: Mapped[str | None] = mapped_column(String(255), comment="동의한 항목 (talk_message 가 있어야 카톡 알림 가능)")

    user: Mapped[User] = relationship(back_populates="kakao_token")

    def can_send_talk(self) -> bool:
        return "talk_message" in (self.scopes or "").split()


# ---------------------------------------------------------------- 공항

class Airport(Base):
    """공항 (airports)"""
    __tablename__ = "airports"
    __table_args__ = MYSQL_ARGS

    airport_code: Mapped[str] = mapped_column(CHAR(3), primary_key=True, comment="IATA 공항 코드")
    airport_name: Mapped[str] = mapped_column(String(100))
    timezone: Mapped[str] = mapped_column(String(64), comment="공항 기준 시간대 (예: Asia/Seoul)")
    map_reference: Mapped[str | None] = mapped_column(Text, comment="공항 지도 자료 참조값")

    facilities: Mapped[list["AirportFacility"]] = relationship(back_populates="airport", cascade="all, delete-orphan")
    rules: Mapped[list["AirportRule"]] = relationship(back_populates="airport", cascade="all, delete-orphan")

    def has_map(self) -> bool:
        return bool(self.map_reference)


class AirportFacility(Base):
    """공항 시설 (airport_facilities)"""
    __tablename__ = "airport_facilities"
    __table_args__ = MYSQL_ARGS

    facility_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    airport_code: Mapped[str] = mapped_column(ForeignKey("airports.airport_code", ondelete="CASCADE"), index=True)
    facility_type: Mapped[str] = mapped_column(String(20), comment="카운터·탑승구·승강장·주차장·편의시설 등")
    facility_name: Mapped[str] = mapped_column(String(100))
    terminal: Mapped[str | None] = mapped_column(String(20))
    location_info: Mapped[dict | None] = mapped_column(JSON, comment="층·구역·지도 좌표 등")
    guide_text: Mapped[str | None] = mapped_column(Text)

    airport: Mapped[Airport] = relationship(back_populates="facilities")

    def matches_type(self, kind: str) -> bool:
        return self.facility_type == kind


class AirportRule(Base):
    """공항 수속·마감정보 (airport_rules)"""
    __tablename__ = "airport_rules"
    __table_args__ = MYSQL_ARGS

    rule_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    airport_code: Mapped[str] = mapped_column(ForeignKey("airports.airport_code", ondelete="CASCADE"), index=True)
    airline_code: Mapped[str | None] = mapped_column(String(3), comment="특정 항공사 기준일 때")
    terminal: Mapped[str | None] = mapped_column(String(20))
    rule_type: Mapped[str] = mapped_column(String(20), comment="체크인 시작·체크인 마감·수하물 접수·보안검색·탑승구 도착 등")
    required_minutes: Mapped[int | None] = mapped_column(Integer, comment="절차 예상 소요시간(분)")
    minutes_before_departure: Mapped[int | None] = mapped_column(Integer, comment="출발 몇 분 전 기준인지")
    source_reference: Mapped[str | None] = mapped_column(Text)

    airport: Mapped[Airport] = relationship(back_populates="rules")

    def has_timing_data(self) -> bool:
        return self.required_minutes is not None or self.minutes_before_departure is not None


# ---------------------------------------------------------------- 좌석 배치 (초기 크롤링 데이터)

class SeatLayout(Base):
    """좌석 배치 (seat_layouts)"""
    __tablename__ = "seat_layouts"
    __table_args__ = (UniqueConstraint("airline_code", "aircraft_type", "layout_version",
                                       name="uq_seat_layouts_airline_aircraft_version"), MYSQL_ARGS)

    layout_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    airline_code: Mapped[str] = mapped_column(String(3), comment="항공사 코드 (KE, YP, TW)")
    aircraft_type: Mapped[str] = mapped_column(String(20), comment="기종 (예: B787-9)")
    layout_version: Mapped[str] = mapped_column(String(30), comment="동일 기종 내 배치 버전 (예: 9-278)")
    source_reference: Mapped[str | None] = mapped_column(Text, comment="배치정보 출처")
    facilities: Mapped[list | None] = mapped_column(
        JSON, comment="화장실·갤리·출입문·요람 위치 목록 (type, after_row, before_row, side, deck, position)")
    data_sources: Mapped[dict | None] = mapped_column(JSON, comment="좌석 특성 항목별 출처")
    display_name: Mapped[str | None] = mapped_column(String(60), comment="화면 표시 이름 (예: 787-9 (278석))")
    cabin_rows: Mapped[list | None] = mapped_column(
        JSON, comment="좌석맵 그리기용 열 구조 [{row, cabin_class, groups, deck}] (groups: 통로로 나뉜 좌석 묶음, '.' 은 빈 자리)")
    engine_position: Mapped[float | None] = mapped_column(comment="1층 열 순번 기준 엔진(날개) 위치 근사값")

    seats: Mapped[list["Seat"]] = relationship(back_populates="layout", cascade="all, delete-orphan")

    def matches(self, airline: str, aircraft: str) -> bool:
        return self.airline_code == airline and self.aircraft_type == aircraft


class Seat(Base):
    """좌석 특성 (seats)"""
    __tablename__ = "seats"
    __table_args__ = (UniqueConstraint("layout_id", "seat_number", name="uq_seats_layout_seat_number"), MYSQL_ARGS)

    seat_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    layout_id: Mapped[int] = mapped_column(ForeignKey("seat_layouts.layout_id", ondelete="CASCADE"), index=True)
    seat_number: Mapped[str] = mapped_column(String(5), comment="좌석번호 (예: 28D)")
    zone: Mapped[str | None] = mapped_column(String(10), comment="front·middle·back")
    traits: Mapped[dict] = mapped_column(
        JSON, comment="창가·통로·레그룸·비상구 열·요람, 화장실/출입문까지 거리(열)와 근접 점수(0~100)")
    restrictions: Mapped[dict | None] = mapped_column(JSON, comment="반려동물·장애인 지정, 비상구 좌석 조건 등")

    layout: Mapped[SeatLayout] = relationship(back_populates="seats")

    def has_trait(self, name: str) -> bool:
        """확인된 좌석 특성 여부만 본다. 예약 가능 여부는 판정하지 않는다."""
        return bool(self.traits and self.traits.get(name))


class AircraftRegistration(Base):
    """기체 등록번호 → 좌석 배치 (aircraft_registrations). 같은 기종이라도 배치가 여러 개인 경우를 가려낸다.

    항공사가 공개하지 않는 정보라 공개 자료로 한 대씩 확인해서 data/aircraft_registrations.csv 에 넣고 seed 로 반영한다.
    """
    __tablename__ = "aircraft_registrations"
    __table_args__ = MYSQL_ARGS

    registration: Mapped[str] = mapped_column(String(10), primary_key=True, comment="기체 등록번호 (예: HL8247)")
    airline_code: Mapped[str] = mapped_column(String(3))
    layout_id: Mapped[int] = mapped_column(ForeignKey("seat_layouts.layout_id", ondelete="CASCADE"), index=True)
    source: Mapped[str | None] = mapped_column(Text, comment="확인한 근거 (자료 주소·확인 방법)")
    verified_on: Mapped[date | None] = mapped_column(Date, comment="확인한 날짜")

    layout: Mapped[SeatLayout] = relationship()


# ---------------------------------------------------------------- 여행·항공편

class Trip(Base):
    """여행·항공편 정보 (trips). user_id 는 로그인 세션에서 서버가 결정한다."""
    __tablename__ = "trips"
    __table_args__ = MYSQL_ARGS

    trip_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    flight_number: Mapped[str] = mapped_column(String(10), comment="항공편명 (예: KE123)")
    flight_date: Mapped[date] = mapped_column(Date, comment="출발일 (현지 기준)")
    departure_at: Mapped[datetime | None] = mapped_column(DateTime, comment="출발시각 (UTC)")
    departure_airport_code: Mapped[str | None] = mapped_column(ForeignKey("airports.airport_code"))
    airline_code: Mapped[str | None] = mapped_column(String(3))
    aircraft_type: Mapped[str | None] = mapped_column(String(20))
    aircraft_registration: Mapped[str | None] = mapped_column(String(10), comment="기체 등록번호 (인천공항 운항정보에서 받음)")
    terminal: Mapped[str | None] = mapped_column(String(20))
    gate: Mapped[str | None] = mapped_column(String(10))
    flight_status: Mapped[str | None] = mapped_column(String(20))
    layout_id: Mapped[int | None] = mapped_column(ForeignKey("seat_layouts.layout_id", ondelete="SET NULL"))
    arrival_airport_code: Mapped[str | None] = mapped_column(ForeignKey("airports.airport_code"))
    arrival_at: Mapped[datetime | None] = mapped_column(DateTime, comment="도착시각 (UTC)")

    user: Mapped[User] = relationship(back_populates="trips")
    layout: Mapped[SeatLayout | None] = relationship()
    departure_airport: Mapped["Airport | None"] = relationship(foreign_keys=[departure_airport_code])
    seat_preference: Mapped["SeatPreference | None"] = relationship(back_populates="trip", cascade="all, delete-orphan")
    seat_recommendation: Mapped["SeatRecommendation | None"] = relationship(back_populates="trip", cascade="all, delete-orphan")
    travel_plan: Mapped["TravelPlan | None"] = relationship(back_populates="trip", cascade="all, delete-orphan")
    notifications: Mapped[list["NotificationSetting"]] = relationship(back_populates="trip", cascade="all, delete-orphan")

    FLIGHT_FIELDS = ("departure_at", "departure_airport_code", "airline_code", "aircraft_type", "aircraft_registration",
                     "terminal", "gate", "flight_status", "layout_id", "arrival_airport_code", "arrival_at")

    def update_flight(self, info: dict) -> None:
        """검증된 항공편 정보를 반영한다. 관련 추천·계산 무효화는 기능 모듈에서 함께 처리한다."""
        for key in self.FLIGHT_FIELDS:
            if key in info:
                setattr(self, key, info[key])


class SeatPreference(Base):
    """좌석 선호 응답 (seat_preferences)"""
    __tablename__ = "seat_preferences"
    __table_args__ = MYSQL_ARGS

    preference_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    trip_id: Mapped[int] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), unique=True)
    question_version: Mapped[str] = mapped_column(String(20))
    answers: Mapped[dict] = mapped_column(JSON, comment="질문 코드별 선호 응답")

    trip: Mapped[Trip] = relationship(back_populates="seat_preference")

    def update_answers(self, answers: dict, question_version: str | None = None) -> None:
        self.answers = answers
        if question_version:
            self.question_version = question_version


class SeatRecommendation(Base):
    """좌석 추천 결과 (seat_recommendations)"""
    __tablename__ = "seat_recommendations"
    __table_args__ = MYSQL_ARGS

    recommendation_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    trip_id: Mapped[int] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), unique=True)
    layout_id: Mapped[int | None] = mapped_column(ForeignKey("seat_layouts.layout_id", ondelete="SET NULL"))
    result_type: Mapped[str] = mapped_column(String(10), comment="seat·zone·no_data")
    recommendation_data: Mapped[dict] = mapped_column(JSON, comment="추천 좌석/구역, 점수·순위·이유, 적용한 선호 응답")

    trip: Mapped[Trip] = relationship(back_populates="seat_recommendation")

    def replace_result(self, data: dict) -> None:
        self.result_type = data["result_type"]
        self.layout_id = data.get("layout_id")
        self.recommendation_data = data["recommendation_data"]


class TravelPlan(Base):
    """출발시각 계산 (travel_plans)"""
    __tablename__ = "travel_plans"
    __table_args__ = MYSQL_ARGS

    plan_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    trip_id: Mapped[int] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), unique=True)
    origin: Mapped[dict] = mapped_column(JSON, comment="출발지 주소와 위도·경도")
    travel_mode: Mapped[str] = mapped_column(String(20))
    has_checked_baggage: Mapped[bool] = mapped_column(Boolean)
    checkin_completed: Mapped[bool] = mapped_column(Boolean)
    personal_schedule_minutes: Mapped[int] = mapped_column(Integer)
    airport_buffer_minutes: Mapped[int] = mapped_column(Integer)
    travel_buffer_minutes: Mapped[int] = mapped_column(Integer)
    travel_minutes: Mapped[int | None] = mapped_column(Integer, comment="조회한 예상 이동시간")
    recommended_leave_at: Mapped[datetime | None] = mapped_column(DateTime, comment="권장 출발시각 (UTC)")
    recommended_airport_arrival_at: Mapped[datetime | None] = mapped_column(DateTime, comment="권장 공항 도착시각 (UTC)")
    calculation_status: Mapped[str] = mapped_column(String(20), comment="done·insufficient·stale 등")
    calculation_details: Mapped[dict | None] = mapped_column(JSON)

    trip: Mapped[Trip] = relationship(back_populates="travel_plan")

    RESULT_FIELDS = ("travel_minutes", "recommended_leave_at", "recommended_airport_arrival_at",
                     "calculation_status", "calculation_details")

    def apply_result(self, data: dict) -> None:
        for key in self.RESULT_FIELDS:
            if key in data:
                setattr(self, key, data[key])

    def mark_stale(self) -> None:
        """조건 변경(항공편 시간 변경 등)으로 기존 계산 결과가 유효하지 않음을 표시한다."""
        self.calculation_status = "stale"


# ---------------------------------------------------------------- 알림

class NotificationSetting(Base):
    """알림 설정 (notification_settings)"""
    __tablename__ = "notification_settings"
    __table_args__ = MYSQL_ARGS

    notification_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    trip_id: Mapped[int] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), index=True)
    notification_type: Mapped[str] = mapped_column(String(20), comment="checkin·departure·flight_change·seat_reminder")
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime, comment="예정 시각 (UTC)")
    lead_minutes: Mapped[int | None] = mapped_column(Integer, comment="기준 시각보다 몇 분 먼저")
    delivery_method: Mapped[str] = mapped_column(String(20), comment="구현 시 확정할 전달 방식")
    recipient_reference: Mapped[str] = mapped_column(Text, comment="수신 대상 참조값")
    receive_consent: Mapped[bool] = mapped_column(Boolean)
    setting_status: Mapped[str] = mapped_column(String(10), comment="active·disabled·expired")

    trip: Mapped[Trip] = relationship(back_populates="notifications")
    deliveries: Mapped[list["NotificationDelivery"]] = relationship(back_populates="setting", cascade="all, delete-orphan")

    SETTING_FIELDS = ("notification_type", "scheduled_at", "lead_minutes", "delivery_method",
                      "recipient_reference", "receive_consent", "setting_status")

    def update_settings(self, data: dict) -> None:
        for key in self.SETTING_FIELDS:
            if key in data:
                setattr(self, key, data[key])

    def disable(self) -> None:
        """발송 작업은 발송 직전에 활성 상태를 다시 확인한다."""
        self.setting_status = "disabled"


class NotificationDelivery(Base):
    """알림 발송 결과 (notification_deliveries). 같은 발송 건 중복 등록을 막는다."""
    __tablename__ = "notification_deliveries"
    __table_args__ = (UniqueConstraint("notification_id", "event_key", name="uq_deliveries_notification_event"),
                      MYSQL_ARGS)

    delivery_id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    notification_id: Mapped[int] = mapped_column(
        ForeignKey("notification_settings.notification_id", ondelete="CASCADE"), index=True)
    event_key: Mapped[str] = mapped_column(String(64), comment="같은 발송 대상을 구분하는 값")
    message_content: Mapped[dict] = mapped_column(JSON, comment="알림 제목·본문·화면 연결정보")
    delivery_status: Mapped[str] = mapped_column(String(20), comment="pending·sent·failed·unknown")
    result_message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime, default=lambda: datetime.now(timezone.utc).replace(tzinfo=None), comment="발송 시도 시각 (UTC)")

    setting: Mapped[NotificationSetting] = relationship(back_populates="deliveries")

    def record_result(self, data: dict) -> None:
        """발송 처리 결과만 기록한다. 사용자가 실제로 읽었는지와는 구분한다."""
        self.delivery_status = data["delivery_status"]
        self.result_message = data.get("result_message")
