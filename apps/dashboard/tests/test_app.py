# このファイルの役割：
#   ダッシュボードの画面（/）が正しく表示されるかを確かめるテストです。
#   リポジトリのルートで `pytest` を実行すると動きます。

from apps.dashboard import app as app_module
from apps.dashboard import config
from tests.html_helpers import dashboard_js_config


def test_index_shows_three_empty_frames(monkeypatch):
    """PANELS がすべて None なら、「準備中」の枠が3つ表示される。"""
    monkeypatch.setattr(config, "PANELS", [None, None, None])
    client = app_module.app.test_client()

    response = client.get("/")

    assert response.status_code == 200
    html = response.get_data(as_text=True)
    assert html.count("panel-empty") == 3
    assert "準備中" in html


def test_index_passes_night_wake_seconds_to_browser():
    """夜間表示から一時的に戻したあと、操作がないまま夜間表示に戻るまでの秒数（5分）がブラウザに渡る。"""
    html = app_module.app.test_client().get("/").get_data(as_text=True)
    assert dashboard_js_config(html)["nightWakeSeconds"] == 300


def test_index_passes_custom_night_wake_seconds_to_browser(monkeypatch):
    """待ち時間を設定で変更したときも、その値をブラウザに渡す。"""
    monkeypatch.setattr(config, "NIGHT_WAKE_SECONDS", 45)
    html = app_module.app.test_client().get("/").get_data(as_text=True)
    assert dashboard_js_config(html)["nightWakeSeconds"] == 45
