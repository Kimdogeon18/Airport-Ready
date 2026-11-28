from app import security


def test_kimpo_keeps_partial_congestion_when_airport_stops_reporting_times(monkeypatch):
    monkeypatch.setattr(security.kac, "congestion", lambda code: [{
        "IATA_APCD": code, "PRC_HR": "22:45", "CGDR_A_LVL": 0, "CGDR_B_LVL": 0, "CGDR_C_LVL": 1,
    }])
    monkeypatch.setattr(security.kac, "process_time", lambda code: [{
        "IATA_APCD": code, "PRC_HR": "22:45", "OPR_STS_CD": "0", "STY_TCT_AVG_C": 180,
    }])

    result = security.security_status("GMP", None, "domestic")

    assert result["status"] == "ok"
    assert result["operating"] is False
    assert result["observed_at"] == "22:45"
    assert result["stages"][1] == {"id": "security", "level": None, "duration_seconds": None}
    assert result["stages"][2] == {"id": "boarding", "level": 1, "duration_seconds": None}
