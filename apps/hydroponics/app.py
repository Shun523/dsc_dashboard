# このファイルの役割：
#   水耕栽培の専用画面と、ダッシュボード向けの要約API、グラフ用の履歴APIを提供します。
#   単体で動かすときは、ルートで `python -m apps.hydroponics.app` を実行します。

from contextlib import closing
from datetime import datetime, timedelta

from flask import Flask, jsonify, render_template, request, url_for

from . import config, db, judge, summary

app = Flask(__name__)
app.json.ensure_ascii = False

# 履歴APIで、計測した値をそのまま返す最長の期間（時間）。これより長い期間と全期間は1時間ごとの平均にする（仕様書の第10章）
RAW_HISTORY_MAX_HOURS = 168


@app.route("/")
def index():
    """水耕栽培アプリの画面。ダッシュボードとは別のテンプレートを使う。"""
    # 共通の入口から開いた場合は同じサイトの / に戻れます。
    # 単体起動では、戻り先を .env に設定したときだけリンクを出します。
    dashboard_url = config.DASHBOARD_URL or ("/" if request.script_root else None)
    js_config = {
        "summaryUrl": url_for("api_summary"),
        "historyUrl": url_for("api_history"),
        "refreshSeconds": config.SUMMARY_REFRESH_SECONDS,
        "fetchTimeoutSeconds": config.FETCH_TIMEOUT_SECONDS,
        "dashboardUrl": dashboard_url,
        "idleReturnSeconds": (
            config.IDLE_RETURN_SECONDS
            if dashboard_url and request.args.get("from") == "dashboard"
            else 0
        ),
    }
    return render_template(
        "index.html", dashboard_url=dashboard_url, js_config=js_config
    )


@app.route("/api/summary")
def api_summary():
    """専用画面とダッシュボードが同じ要約データを使うための接続口。"""
    try:
        return jsonify(summary.get_summary())
    except Exception:
        app.logger.exception("水耕栽培の表示用データを取得できませんでした")
        return jsonify({"error": "水耕栽培のデータを取得できませんでした"}), 503


@app.route("/api/history")
def api_history():
    """詳細画面のグラフ用に、1つの項目の履歴を返す。例：/api/history?metric=air_temp&hours=24（hours=0 は全期間）"""
    metric = request.args.get("metric", "")
    hours = request.args.get("hours", "24")
    if not metric:
        return jsonify({"error": "metric に項目名（例: air_temp）を指定してください"}), 400
    if not hours.isdigit():
        return jsonify({"error": "hours は0以上の整数で指定してください"}), 400
    hours = int(hours)
    if hours == 0:
        since = ""
    else:
        since = (datetime.now(judge.JST).replace(microsecond=0) - timedelta(hours=hours)).isoformat()
    try:
        with closing(db.connect()) as conn:
            points = db.history(conn, metric, since, hourly=hours == 0 or hours > RAW_HISTORY_MAX_HOURS)
        return jsonify(points)
    except Exception:
        app.logger.exception("水耕栽培の履歴を取得できませんでした")
        return jsonify({"error": "水耕栽培の履歴を取得できませんでした"}), 503


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT, debug=True)
