# このファイルの役割：水耕栽培アプリ単体でも、画面とAPIのURLが正しく動くことを確認します。

import importlib
import re
from contextlib import closing
from datetime import datetime, timedelta, timezone

from apps.hydroponics import config, db
from apps.hydroponics.app import app
from tests.html_helpers import Elements, hydro_js_config

JST = timezone(timedelta(hours=9))


def save(values, minutes_ago):
    """DB（テストごとの一時フォルダ。ルートの conftest.py）に、minutes_ago 分前の計測として保存する。"""
    return save_at(values, datetime.now(JST).replace(second=0, microsecond=0) - timedelta(minutes=minutes_ago))


def save_at(values, when):
    """DBに、when（日本時間の日時）の計測として保存し、保存した計測時刻の文字列を返す。"""
    measured_at = when.isoformat()
    with closing(db.connect()) as conn:
        db.save_readings(conn, values, measured_at)
    return measured_at


def this_hour():
    """今の時刻の「分」以下を切り捨てた日時（1時間ごとの平均の確認に使う）。"""
    return datetime.now(JST).replace(minute=0, second=0, microsecond=0)


def history(query):
    """履歴APIを呼び、ステータスコードとJSONを返す。"""
    response = app.test_client().get("/api/history" + query)
    return response.status_code, response.get_json()


def air_temp(value):
    return {"metric": "air_temp", "label": "気温", "value": value, "unit": "℃"}


def light(value):
    return {"metric": "light", "label": "照度", "value": value, "unit": "lx"}


def test_summary_shows_the_latest_values_from_the_db(monkeypatch):
    monkeypatch.setattr(config, "HYDRO_EXPECTED_METRICS", ["air_temp", "light"])
    monkeypatch.setattr(config, "HYDRO_STAGE", "germination")
    save([air_temp(18.0), light(100.0)], minutes_ago=10)
    newest = save([air_temp(21.5), light(850.0)], minutes_ago=5)
    data = app.test_client().get("/api/summary").get_json()
    assert data["measured_at"] == newest
    assert [(i["metric"], i["value"], i["status"]) for i in data["items"]] == [
        ("air_temp", 21.5, "none"), ("light", 850.0, "none"),
    ]
    assert data["overall"] == "ok"
    assert data["actions"] == []
    assert data["stage"] == {"id": "germination", "label": "発芽まで"}


def test_summary_reports_a_sensor_whose_values_do_not_arrive(monkeypatch):
    # ラズパイで BME280 だけ読めないとき：照度は出し、気温・湿度は欠測として知らせる
    monkeypatch.setattr(config, "HYDRO_EXPECTED_METRICS", ["air_temp", "humidity", "light"])
    save([light(850.0)], minutes_ago=0)
    data = app.test_client().get("/api/summary").get_json()
    statuses = {i["metric"]: i["status"] for i in data["items"]}
    assert statuses == {"air_temp": "stale", "humidity": "stale", "light": "none"}
    assert data["overall"] == "system"
    assert "湿度の値が届いていません。センサーと配線を確認してください" in [a["text"] for a in data["actions"]]


def test_unmeasured_api_does_not_invent_sensor_values():
    response = app.test_client().get("/api/summary")
    assert response.status_code == 200
    data = response.get_json()
    assert data["measured_at"] is None
    assert data["stale"] is True
    assert data["overall"] == "system"
    assert data["items"] == []


def test_summary_shows_the_growth_stage_even_before_measuring(monkeypatch):
    monkeypatch.setattr(config, "HYDRO_STAGE", "seedling")
    data = app.test_client().get("/api/summary").get_json()
    assert data["measured_at"] is None
    assert data["stage"] == {"id": "seedling", "label": "発芽〜本葉"}


def test_unknown_growth_stage_is_reported_instead_of_guessed(monkeypatch):
    # .env の書き間違いを、どれかの段階として扱わずにパネルで気づけるようにする
    monkeypatch.setattr(config, "HYDRO_STAGE", "seeding")
    data = app.test_client().get("/api/summary").get_json()
    assert data["stage"] == {"id": "seeding", "label": None}


def test_growth_stage_is_read_from_env(monkeypatch):
    # ラズパイでは .env の HYDRO_STAGE を書き換えて切り替える。大文字や空白が混じっても読めるようにする
    monkeypatch.setenv("HYDRO_STAGE", " Growing ")
    try:
        importlib.reload(config)
        assert config.HYDRO_STAGE == "growing"
    finally:
        monkeypatch.undo()
        importlib.reload(config)


def test_history_returns_one_metric_within_the_hours_oldest_first():
    save([air_temp(17.0)], minutes_ago=25 * 60)  # 24時間より前なので出さない
    older = save([air_temp(18.0), light(100.0)], minutes_ago=10)
    newer = save([air_temp(18.5)], minutes_ago=5)
    assert history("?metric=air_temp&hours=24") == (200, [
        {"t": older, "v": 18.0}, {"t": newer, "v": 18.5},
    ])


def test_history_uses_24_hours_when_hours_is_omitted():
    save([air_temp(17.0)], minutes_ago=25 * 60)
    recent = save([air_temp(18.0)], minutes_ago=5)
    assert history("?metric=air_temp") == (200, [{"t": recent, "v": 18.0}])


def test_history_of_a_metric_without_values_is_empty():
    # センサーをまだつないでいない項目でも、エラーにせず空のリストを返す（画面は「まだデータがありません」と出す）
    save([air_temp(18.0)], minutes_ago=5)
    assert history("?metric=water_temp&hours=24") == (200, [])


def test_history_longer_than_7_days_returns_hourly_averages():
    hour = this_hour() - timedelta(hours=2)
    save_at([air_temp(18.0)], hour)
    save_at([air_temp(20.0)], hour + timedelta(minutes=5))
    save_at([air_temp(22.0)], hour + timedelta(hours=1))
    # 168時間（7日）ちょうどまでは、計測した値をそのまま返す
    assert len(history("?metric=air_temp&hours=168")[1]) == 3
    assert history("?metric=air_temp&hours=169") == (200, [
        {"t": hour.isoformat(), "v": 19.0},
        {"t": (hour + timedelta(hours=1)).isoformat(), "v": 22.0},
    ])


def test_history_with_hours_0_returns_the_whole_period_as_hourly_averages():
    long_ago = this_hour() - timedelta(days=30)
    save_at([air_temp(15.0)], long_ago)
    save_at([air_temp(17.0)], long_ago + timedelta(minutes=5))
    assert history("?metric=air_temp&hours=0") == (200, [{"t": long_ago.isoformat(), "v": 16.0}])


def test_history_rejects_a_missing_metric_or_wrong_hours():
    for query in ["", "?hours=24", "?metric=air_temp&hours=abc", "?metric=air_temp&hours=-1"]:
        status, data = history(query)
        assert status == 400, query
        assert set(data) == {"error"}, query


def test_history_failure_does_not_expose_the_exception(monkeypatch):
    def fail(*args, **kwargs):
        raise RuntimeError("internal-secret-test-value")

    monkeypatch.setattr(db, "history", fail)
    assert history("?metric=air_temp") == (503, {"error": "水耕栽培の履歴を取得できませんでした"})


def test_standalone_urls_and_optional_dashboard_link(monkeypatch):
    monkeypatch.setattr(config, "DASHBOARD_URL", "")
    client = app.test_client()
    response = client.get("/?from=dashboard")
    assert response.status_code == 200
    html = response.get_data(as_text=True)
    js_config = hydro_js_config(html)
    assert js_config["summaryUrl"] == "/api/summary"
    assert js_config["historyUrl"] == "/api/history"
    assert js_config["idleReturnSeconds"] == 0
    assert "ダッシュボードに戻る" not in html
    cdn_scripts = []
    for tag, attrs in Elements(html).elements:
        src = attrs.get("src") if tag == "script" else None
        if src and src.startswith("https://"):
            cdn_scripts.append(src)
            # CDNのライブラリは、バージョンを固定し、中身が書き換えられていないかをブラウザに確かめさせる
            assert re.search(r"@\d+\.\d+\.\d+/", src), src
            assert attrs.get("integrity", "").startswith("sha384-"), src
            assert attrs.get("crossorigin") == "anonymous", src
        elif src:
            assert client.get(src).status_code == 200

    # グラフ（Chart.js）と、時刻の軸に使う部品（日付アダプター）の2つを読み込む
    assert [src.split("/npm/")[1].split("@")[0] for src in cdn_scripts] == ["chart.js", "chartjs-adapter-date-fns"]

    monkeypatch.setattr(config, "DASHBOARD_URL", "https://dashboard.example.test/")
    html = client.get("/?from=dashboard").get_data(as_text=True)
    assert hydro_js_config(html)["dashboardUrl"] == "https://dashboard.example.test/"
    assert hydro_js_config(html)["idleReturnSeconds"] == 180
    assert hydro_js_config(client.get("/").get_data(as_text=True))["idleReturnSeconds"] == 0
