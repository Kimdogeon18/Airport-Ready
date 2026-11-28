from types import SimpleNamespace

from app import airport_maps


def test_split_and_rotated_gate_labels(monkeypatch):
    svg = """
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 400">
        <g>
            <text transform="translate(130 30)">탑승구</text>
            <text transform="translate(175 30)">12A</text>
        </g>
        <text transform="translate(490 175) rotate(45.6)">탑승구 37</text>
        <text x="52" y="175">탑승구 R1</text>
        <text x="30" y="70">탑승구</text>
        <text x="32" y="100">4</text>
    </svg>
    """
    response = SimpleNamespace(content=svg.encode(), raise_for_status=lambda: None)
    monkeypatch.setattr(airport_maps.requests, "get", lambda *_, **__: response)

    pins = airport_maps._map_label_pins("https://example.test/floor", "gate", 0)

    assert [pin["name"] for pin in pins] == ["12A번 탑승구", "37번 탑승구", "R1번 탑승구"]
    assert [pin["left"] for pin in pins] == [13, 49, 5.2]
