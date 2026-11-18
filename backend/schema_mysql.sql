CREATE TABLE alembic_version (
    version_num VARCHAR(32) NOT NULL, 
    CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);

-- Running upgrade  -> 841c88cd60d9

CREATE TABLE airports (
    airport_code CHAR(3) NOT NULL COMMENT 'IATA 공항 코드', 
    airport_name VARCHAR(100) NOT NULL, 
    timezone VARCHAR(64) NOT NULL COMMENT '공항 기준 시간대 (예: Asia/Seoul)', 
    map_reference TEXT COMMENT '공항 지도 자료 참조값', 
    PRIMARY KEY (airport_code)
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE TABLE seat_layouts (
    layout_id BIGINT NOT NULL AUTO_INCREMENT, 
    airline_code VARCHAR(3) NOT NULL COMMENT '항공사 코드 (KE, YP, TW)', 
    aircraft_type VARCHAR(20) NOT NULL COMMENT '기종 (예: B787-9)', 
    layout_version VARCHAR(30) NOT NULL COMMENT '동일 기종 내 배치 버전 (예: 9-278)', 
    source_reference TEXT COMMENT '배치정보 출처', 
    PRIMARY KEY (layout_id), 
    CONSTRAINT uq_seat_layouts_airline_aircraft_version UNIQUE (airline_code, aircraft_type, layout_version)
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE TABLE users (
    user_id BIGINT NOT NULL COMMENT '서비스 사용자 번호' AUTO_INCREMENT, 
    google_sub VARCHAR(255) NOT NULL COMMENT '검증된 구글 계정의 고유 sub', 
    email VARCHAR(254) COMMENT '구글 제공 이메일. 표시용, 식별키로 쓰지 않음', 
    display_name VARCHAR(100) COMMENT '표시 이름', 
    PRIMARY KEY (user_id), 
    UNIQUE (google_sub)
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE TABLE airport_facilities (
    facility_id BIGINT NOT NULL AUTO_INCREMENT, 
    airport_code CHAR(3) NOT NULL, 
    facility_type VARCHAR(20) NOT NULL COMMENT '카운터·탑승구·승강장·주차장·편의시설 등', 
    facility_name VARCHAR(100) NOT NULL, 
    terminal VARCHAR(20), 
    location_info JSON COMMENT '층·구역·지도 좌표 등', 
    guide_text TEXT, 
    PRIMARY KEY (facility_id), 
    FOREIGN KEY(airport_code) REFERENCES airports (airport_code) ON DELETE CASCADE
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE INDEX ix_airport_facilities_airport_code ON airport_facilities (airport_code);

CREATE TABLE airport_rules (
    rule_id BIGINT NOT NULL AUTO_INCREMENT, 
    airport_code CHAR(3) NOT NULL, 
    airline_code VARCHAR(3) COMMENT '특정 항공사 기준일 때', 
    terminal VARCHAR(20), 
    rule_type VARCHAR(20) NOT NULL COMMENT '체크인 시작·체크인 마감·수하물 접수·보안검색·탑승구 도착 등', 
    required_minutes INTEGER COMMENT '절차 예상 소요시간(분)', 
    minutes_before_departure INTEGER COMMENT '출발 몇 분 전 기준인지', 
    source_reference TEXT, 
    PRIMARY KEY (rule_id), 
    FOREIGN KEY(airport_code) REFERENCES airports (airport_code) ON DELETE CASCADE
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE INDEX ix_airport_rules_airport_code ON airport_rules (airport_code);

CREATE TABLE seats (
    seat_id BIGINT NOT NULL AUTO_INCREMENT, 
    layout_id BIGINT NOT NULL, 
    seat_number VARCHAR(5) NOT NULL COMMENT '좌석번호 (예: 28D)', 
    zone VARCHAR(10) COMMENT 'front·middle·back', 
    traits JSON NOT NULL COMMENT '창가·통로·레그룸·비상구·화장실 근처 등', 
    restrictions JSON COMMENT '반려동물·장애인 지정, 비상구 좌석 조건 등', 
    PRIMARY KEY (seat_id), 
    FOREIGN KEY(layout_id) REFERENCES seat_layouts (layout_id) ON DELETE CASCADE, 
    CONSTRAINT uq_seats_layout_seat_number UNIQUE (layout_id, seat_number)
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE INDEX ix_seats_layout_id ON seats (layout_id);

CREATE TABLE trips (
    trip_id BIGINT NOT NULL AUTO_INCREMENT, 
    user_id BIGINT NOT NULL, 
    flight_number VARCHAR(10) NOT NULL COMMENT '항공편명 (예: KE123)', 
    flight_date DATE NOT NULL COMMENT '출발일 (현지 기준)', 
    departure_at DATETIME COMMENT '출발시각 (UTC)', 
    departure_airport_code CHAR(3), 
    airline_code VARCHAR(3), 
    aircraft_type VARCHAR(20), 
    terminal VARCHAR(20), 
    gate VARCHAR(10), 
    flight_status VARCHAR(20), 
    layout_id BIGINT, 
    arrival_airport_code CHAR(3), 
    arrival_at DATETIME COMMENT '도착시각 (UTC)', 
    PRIMARY KEY (trip_id), 
    FOREIGN KEY(arrival_airport_code) REFERENCES airports (airport_code), 
    FOREIGN KEY(departure_airport_code) REFERENCES airports (airport_code), 
    FOREIGN KEY(layout_id) REFERENCES seat_layouts (layout_id) ON DELETE SET NULL, 
    FOREIGN KEY(user_id) REFERENCES users (user_id) ON DELETE CASCADE
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE INDEX ix_trips_user_id ON trips (user_id);

CREATE TABLE user_sessions (
    session_id BIGINT NOT NULL COMMENT '로그인 세션 번호' AUTO_INCREMENT, 
    user_id BIGINT NOT NULL, 
    token_hash CHAR(64) NOT NULL COMMENT '세션 토큰의 SHA-256 해시', 
    expires_at DATETIME NOT NULL COMMENT '세션 만료시각 (UTC)', 
    revoked_at DATETIME COMMENT '해제시각. NULL이면 해제되지 않음', 
    PRIMARY KEY (session_id), 
    FOREIGN KEY(user_id) REFERENCES users (user_id) ON DELETE CASCADE, 
    UNIQUE (token_hash)
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE INDEX ix_user_sessions_user_id ON user_sessions (user_id);

CREATE TABLE notification_settings (
    notification_id BIGINT NOT NULL AUTO_INCREMENT, 
    trip_id BIGINT NOT NULL, 
    notification_type VARCHAR(20) NOT NULL COMMENT 'checkin·departure·flight_change·seat_reminder', 
    scheduled_at DATETIME COMMENT '예정 시각 (UTC)', 
    lead_minutes INTEGER COMMENT '기준 시각보다 몇 분 먼저', 
    delivery_method VARCHAR(20) NOT NULL COMMENT '구현 시 확정할 전달 방식', 
    recipient_reference TEXT NOT NULL COMMENT '수신 대상 참조값', 
    receive_consent BOOL NOT NULL, 
    setting_status VARCHAR(10) NOT NULL COMMENT 'active·disabled·expired', 
    PRIMARY KEY (notification_id), 
    FOREIGN KEY(trip_id) REFERENCES trips (trip_id) ON DELETE CASCADE
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE INDEX ix_notification_settings_trip_id ON notification_settings (trip_id);

CREATE TABLE seat_preferences (
    preference_id BIGINT NOT NULL AUTO_INCREMENT, 
    trip_id BIGINT NOT NULL, 
    question_version VARCHAR(20) NOT NULL, 
    answers JSON NOT NULL COMMENT '질문 코드별 선호 응답', 
    PRIMARY KEY (preference_id), 
    FOREIGN KEY(trip_id) REFERENCES trips (trip_id) ON DELETE CASCADE, 
    UNIQUE (trip_id)
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE TABLE seat_recommendations (
    recommendation_id BIGINT NOT NULL AUTO_INCREMENT, 
    trip_id BIGINT NOT NULL, 
    layout_id BIGINT, 
    result_type VARCHAR(10) NOT NULL COMMENT 'seat·zone·no_data', 
    recommendation_data JSON NOT NULL COMMENT '추천 좌석/구역, 점수·순위·이유, 적용한 선호 응답', 
    PRIMARY KEY (recommendation_id), 
    FOREIGN KEY(layout_id) REFERENCES seat_layouts (layout_id) ON DELETE SET NULL, 
    FOREIGN KEY(trip_id) REFERENCES trips (trip_id) ON DELETE CASCADE, 
    UNIQUE (trip_id)
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE TABLE travel_plans (
    plan_id BIGINT NOT NULL AUTO_INCREMENT, 
    trip_id BIGINT NOT NULL, 
    origin JSON NOT NULL COMMENT '출발지 주소와 위도·경도', 
    travel_mode VARCHAR(20) NOT NULL, 
    has_checked_baggage BOOL NOT NULL, 
    checkin_completed BOOL NOT NULL, 
    personal_schedule_minutes INTEGER NOT NULL, 
    airport_buffer_minutes INTEGER NOT NULL, 
    travel_buffer_minutes INTEGER NOT NULL, 
    travel_minutes INTEGER COMMENT '조회한 예상 이동시간', 
    recommended_leave_at DATETIME COMMENT '권장 출발시각 (UTC)', 
    recommended_airport_arrival_at DATETIME COMMENT '권장 공항 도착시각 (UTC)', 
    calculation_status VARCHAR(20) NOT NULL COMMENT 'done·insufficient·stale 등', 
    calculation_details JSON, 
    PRIMARY KEY (plan_id), 
    FOREIGN KEY(trip_id) REFERENCES trips (trip_id) ON DELETE CASCADE, 
    UNIQUE (trip_id)
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE TABLE notification_deliveries (
    delivery_id BIGINT NOT NULL AUTO_INCREMENT, 
    notification_id BIGINT NOT NULL, 
    event_key VARCHAR(64) NOT NULL COMMENT '같은 발송 대상을 구분하는 값', 
    message_content JSON NOT NULL COMMENT '알림 제목·본문·화면 연결정보', 
    delivery_status VARCHAR(20) NOT NULL COMMENT 'pending·sent·failed·unknown', 
    result_message TEXT, 
    PRIMARY KEY (delivery_id), 
    FOREIGN KEY(notification_id) REFERENCES notification_settings (notification_id) ON DELETE CASCADE, 
    CONSTRAINT uq_deliveries_notification_event UNIQUE (notification_id, event_key)
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE INDEX ix_notification_deliveries_notification_id ON notification_deliveries (notification_id);

INSERT INTO alembic_version (version_num) VALUES ('841c88cd60d9');

-- Running upgrade 841c88cd60d9 -> 53bba0e43de9

ALTER TABLE seat_layouts ADD COLUMN facilities JSON COMMENT '화장실·갤리·출입문·요람 위치 목록 (type, after_row, before_row, side, deck, position)';

ALTER TABLE seat_layouts ADD COLUMN data_sources JSON COMMENT '좌석 특성 항목별 출처';

UPDATE alembic_version SET version_num='53bba0e43de9' WHERE alembic_version.version_num = '841c88cd60d9';

-- Running upgrade 53bba0e43de9 -> a50b0cbb7566

CREATE TABLE kakao_tokens (
    user_id BIGINT NOT NULL, 
    access_token TEXT NOT NULL, 
    refresh_token TEXT, 
    access_expires_at DATETIME NOT NULL COMMENT '액세스 토큰 만료 (UTC, 보통 6시간)', 
    refresh_expires_at DATETIME COMMENT '리프레시 토큰 만료 (UTC, 보통 2달)', 
    scopes VARCHAR(255) COMMENT '동의한 항목 (talk_message 가 있어야 카톡 알림 가능)', 
    PRIMARY KEY (user_id), 
    FOREIGN KEY(user_id) REFERENCES users (user_id) ON DELETE CASCADE
)CHARSET=utf8mb4 ENGINE=InnoDB;

ALTER TABLE seats MODIFY traits JSON NOT NULL COMMENT '창가·통로·레그룸·비상구 열·요람, 화장실/출입문까지 거리(열)와 근접 점수(0~100)';

ALTER TABLE users ADD COLUMN auth_provider VARCHAR(10) NOT NULL COMMENT '로그인 방식 google·kakao. 알림 전달 방식(Gmail·카카오톡)도 이걸로 정한다' DEFAULT 'google';

ALTER TABLE users ADD COLUMN kakao_id VARCHAR(32) COMMENT '카카오 회원번호 (카카오 로그인)';

ALTER TABLE users MODIFY google_sub VARCHAR(255) NULL COMMENT '검증된 구글 계정의 고유 sub (구글 로그인)';

ALTER TABLE users MODIFY email VARCHAR(254) NULL COMMENT '구글이 확인한 이메일. 표시·메일 알림용, 식별키로 쓰지 않음';

ALTER TABLE users ADD CONSTRAINT uq_users_kakao_id UNIQUE (kakao_id);

UPDATE alembic_version SET version_num='a50b0cbb7566' WHERE alembic_version.version_num = '53bba0e43de9';

-- Running upgrade a50b0cbb7566 -> 12cc3c61cd14

ALTER TABLE seat_layouts ADD COLUMN display_name VARCHAR(60) COMMENT '화면 표시 이름 (예: 787-9 (278석))';

ALTER TABLE seat_layouts ADD COLUMN cabin_rows JSON COMMENT '좌석맵 그리기용 열 구조 [{row, cabin_class, groups, deck}] (groups: 통로로 나뉜 좌석 묶음, ''.'' 은 빈 자리)';

ALTER TABLE seat_layouts ADD COLUMN engine_position FLOAT COMMENT '1층 열 순번 기준 엔진(날개) 위치 근사값';

UPDATE alembic_version SET version_num='12cc3c61cd14' WHERE alembic_version.version_num = 'a50b0cbb7566';

-- Running upgrade 12cc3c61cd14 -> b01076c63dfd

ALTER TABLE notification_deliveries ADD COLUMN created_at DATETIME COMMENT '발송 시도 시각 (UTC)';

UPDATE alembic_version SET version_num='b01076c63dfd' WHERE alembic_version.version_num = '12cc3c61cd14';

-- Running upgrade b01076c63dfd -> 54bd0fe61076

CREATE TABLE aircraft_registrations (
    registration VARCHAR(10) NOT NULL COMMENT '기체 등록번호 (예: HL8247)', 
    airline_code VARCHAR(3) NOT NULL, 
    layout_id BIGINT NOT NULL, 
    source TEXT COMMENT '확인한 근거 (자료 주소·확인 방법)', 
    verified_on DATE COMMENT '확인한 날짜', 
    PRIMARY KEY (registration), 
    FOREIGN KEY(layout_id) REFERENCES seat_layouts (layout_id) ON DELETE CASCADE
)CHARSET=utf8mb4 ENGINE=InnoDB;

CREATE INDEX ix_aircraft_registrations_layout_id ON aircraft_registrations (layout_id);

ALTER TABLE trips ADD COLUMN aircraft_registration VARCHAR(10) COMMENT '기체 등록번호 (인천공항 운항정보에서 받음)';

UPDATE alembic_version SET version_num='54bd0fe61076' WHERE alembic_version.version_num = 'b01076c63dfd';

