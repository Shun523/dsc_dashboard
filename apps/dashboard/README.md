# 部室ダッシュボード

岡山大学DS部の部室に置いたiPadに常時表示する、Webのダッシュボードです。
画面の左半分にNotionのカレンダー、右半分に時計と機能ごとの「パネル」を並べます。

仕様はリポジトリのルートにある `部室ダッシュボード 仕様書.md` を見てください。

ダッシュボードと水耕栽培アプリを一緒に起動する手順は、[ルートのREADME](../../README.md) を見てください。
このREADMEのコマンドも、すべてリポジトリのルートで実行します。
単なる `config.py`・`.env`・`templates/` などのファイル名は、`apps/dashboard/` 内を指します。

## いまできていること

| ステップ | 内容 | 状態 |
| --- | --- | --- |
| 1. 土台 | 左右分割の画面、時計、「準備中」の枠、夜間表示、スマホ向けの縦並び | 完了 |
| 2. カレンダー | Notionの予定を月表示、タップでNotionを開く | 完了 |
| 3. 水耕栽培 | 要約パネルと独立アプリへの遷移 | 接続済み。収集・DBは実装済み、判定は未実装 |
| 4. ラズパイへの設置 | systemd・cron の設定 | 設定ファイルと手順を用意済み。ラズパイでの確認はまだ |
| 5. 外部公開 | Cloudflare Tunnel と Access | 未実装 |

## フォルダの中身

```text
apps/dashboard/
├── README.md          # このファイル
├── requirements.txt   # 使うPythonライブラリの一覧
├── config.py          # 設定値（パネルの並び、夜間の時間帯など）
├── .env.example       # .env（秘密情報）の見本
├── app.py             # Flaskアプリ。画面とAPIのURLをここに並べる
├── notion_calendar.py # Notionから予定を取得し、FullCalendarの形に変換
├── panels/            # パネルごとの「APIが返すデータを作る」Pythonファイル
├── templates/         # 画面のHTML（Jinja2テンプレート）
│   ├── base.html      # 全画面に共通する骨組み
│   ├── index.html     # ダッシュボード
│   └── panels/        # パネルの中身のHTML（empty.html は「準備中」の枠）
├── static/
│   ├── style.css      # 見た目（色、文字の大きさ、配置）
│   ├── dashboard.js   # 時計、夜間表示、パネルの定期更新
│   └── calendar.js    # 左側のカレンダー（FullCalendar）
├── deploy/
│   └── dashboard.service # ラズパイでWebサーバーを自動で起動する systemd の設定
├── tests/             # pytest のテスト
└── logs/              # ログ（Git管理外。起動すると自動で作られる）
```

仕様書の構成から1つだけファイルを増やしています。カレンダーの処理は `static/dashboard.js` に入れず、
`static/calendar.js` に分けました。「カレンダーを直したいときはこのファイル」と分かりやすくするためです。

## 1. 自分のPCで起動する

Python 3.11 以上が必要です。ターミナル（Windowsは「PowerShell」）を開き、
リポジトリのルート（`dsc_dashboard`）に移動してから、次のコマンドを順に実行します。

### 仮想環境を作ってライブラリを入れる（最初の1回だけ）

Mac / Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Windows (PowerShell):

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

> PowerShell で「スクリプトの実行が無効」と出たら、
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` を一度実行してからやり直してください。

### .env を作る（最初の1回だけ）

`.env.example` をコピーして `.env` という名前のファイルを作ります。

```bash
cp apps/dashboard/.env.example apps/dashboard/.env        # Mac / Linux
copy apps\dashboard\.env.example apps\dashboard\.env      # Windows
```

中身はあとで「2. Notion連携の準備」で書きます。空のままでも起動でき、
そのときはカレンダーの下に「Notionが未設定です」と表示されます。

### 起動する

仮想環境が有効な状態（行の先頭に `(.venv)` と出ている状態）で実行します。
2回目以降は、`source .venv/bin/activate`（Windowsは `.venv\Scripts\Activate.ps1`）をしてから起動してください。

```bash
python app.py
```

ブラウザで <http://127.0.0.1:8000/> を開くと、ダッシュボードが表示されます。
止めるときはターミナルで `Ctrl + C` を押します。

> ポート8000番がほかのアプリで使われていて起動できないときは、
> 共通入口は `waitress-serve --host=127.0.0.1 --port=8002 app:application` のように別の番号で起動できます。
> ダッシュボードだけを起動する場合は `python -m apps.dashboard.app` を使います。

### 表示を確かめる

- **夜間表示**：`config.py` の `NIGHT_START` を今の時刻の少し前（例：今が14:30なら `"14:00"`）、
  `NIGHT_END` を少し後（例：`"15:00"`）にして、サーバーを起動し直してから画面を再読み込みします。
  黒い背景に時計だけが出ることを確かめ、画面をタップすると通常の画面に戻ることを確認します。
  その後、操作せずに5分待つと夜間表示に戻ります。短時間で確かめる場合は `NIGHT_WAKE_SECONDS` を
  一時的に `10` にすると、10秒で確認できます。設定を変えるたびにサーバーを起動し直し、画面を再読み込みしてください。
  確認が終わったら、時間帯を `"22:00"` / `"07:00"`、`NIGHT_WAKE_SECONDS` を `300` に戻します。
- **スマホ向けの表示**：ブラウザの幅を狭くすると、時計・カレンダー・パネルが縦に並びます。

### 夜間表示の動き

- 初期設定では22:00〜翌07:00に、黒い背景に時計だけを表示します。黒い画面のどこかをタップすると、通常の画面に一時的に戻ります。
- 通常の画面では、タップ・指やマウスの動き・キー入力・スクロールのたびに5分を数え直し、操作がないまま5分たつと夜間表示に戻ります。
  待ち時間は `config.py` の `NIGHT_WAKE_SECONDS`（秒）で変更できます。
- 夜間表示中は、マウスを動かしたりキーを押したりしても復帰しません。復帰のためのタップで、カレンダーやパネルのリンクが開くこともありません。
- 22:00直前まで操作していた場合は、最後の操作から5分たつまで通常の画面を保ちます。例：21:58に操作すると、22:03に夜間表示になります。
- 再読み込みや専用画面からの「ダッシュボードに戻る」で開き直すと、一時復帰の状態はリセットされ、夜間なら黒い画面から始まります。07:00には操作しなくても通常の画面に戻ります。

### テストを動かす

```bash
pytest
node tests/test_frontend.cjs
```

## 2. Notion連携の準備

カレンダーには、部内Notionのカレンダー用データベースの予定を表示します。
Notionの「インテグレーション」（外部のプログラムがNotionを読むための仕組み）を作り、
そのトークンとデータベースIDを `.env` に書きます。

### (1) インテグレーションを作る

1. <https://www.notion.so/profile/integrations> を開き、「新しいインテグレーション」を押します。
2. 名前（例：`部室ダッシュボード`）を入れ、部のワークスペースを選んで保存します。
3. 「機能」（Capabilities）で **「コンテンツを読み取る」だけ** にチェックを入れ、ほかは外して保存します。
   このダッシュボードはNotionに書き込まないので、読み取りだけで十分です。
4. 「内部インテグレーションシークレット」（`ntn_` で始まる文字列）をコピーし、
   `.env` の `NOTION_TOKEN=` の後ろに貼ります。

> このトークンは、カレンダーを読むための鍵です。Git、Slack、チャット、AIへの質問などに貼らないでください。
> 漏れたかもしれないときは、上の画面で「再発行」してから `.env` を書き換えます。

### (2) カレンダーのデータベースに接続する

インテグレーションは、接続したページやデータベースしか読めません。

1. Notionでカレンダー用のデータベースを（ページ全体で）開きます。
2. 右上の「…」→「接続」（Connections）→ (1) で作ったインテグレーションを選びます。

カレンダーのデータベース **だけ** に接続してください（部のトップページなどに接続すると、その中のすべてが読めてしまいます）。

### (3) データベースIDを調べる

データベースをページ全体で開いたときのURLは、次のような形になっています。

```text
https://www.notion.so/<ワークスペース名>/<32文字の英数字>?v=<ビューのID>
```

`?v=` の前にある **32文字の英数字** がデータベースIDです。`.env` の `NOTION_DATABASE_ID=` の後ろに貼ります。
（URLに `部室カレンダー-0123abcd...` のように名前が付いているときは、最後の32文字だけを使います。）

### (4) タップしたときに開くURLを決める

カレンダーをタップしたときに開くURLを `.env` の `NOTION_CALENDAR_OPEN_URL=` に書きます。
ふつうは (3) で開いたデータベースのURLをそのまま貼ればよいです。

iPadでNotionアプリではなくSafariが開いてしまう場合は、先頭の `https://` を `notion://` に書き換えます。

```text
NOTION_CALENDAR_OPEN_URL=notion://www.notion.so/<ワークスペース名>/<32文字の英数字>
```

### (5) プロパティ名を合わせる

このダッシュボードは、予定のタイトルを「予定」、日付を「日時」という名前のプロパティ（データベースの列）から読みます。
また、「部内カレンダー」の列で「表示しない」が選ばれている予定は出しません（「部内カレンダー」が空の予定は出します）。
Notionの列名や選択肢の名前が違うときは、`config.py` の次の4行を、Notionに合わせて書き換えます。

```python
NOTION_TITLE_PROPERTY = "予定"
NOTION_DATE_PROPERTY = "日時"
NOTION_VISIBILITY_PROPERTY = "部内カレンダー"
NOTION_HIDDEN_VALUE = "表示しない"
```

### (6) 確かめる

サーバーを起動し直して画面を開き、今月の予定が出れば完了です。
「Notionが未設定です」と出るときは `.env` の書き方を、
「予定を取得できません」と出るときは下の「よくあるトラブルと対処」を見てください。

### カレンダーの動き

- 今月を月表示で出します。月が変わると自動で次の月になります（最大で `CALENDAR_REFRESH_SECONDS` 秒＝10分遅れ）。
- 予定は10分ごとに取り直します。サーバーはNotionの結果を5分間使い回すので、Notionに予定を足してから画面に出るまで最大で15分ほどかかります。急ぐときは画面を再読み込みしてください（それでも最大5分）。
- Notionやネットにつながらないときは、前回の予定を残したまま、カレンダーの右上に「最終更新 14:30」と赤字で出ます。
- 表示する月をまたぐ長い予定は、前後31日の範囲で探します（例：31日より前に始まって今月まで続く予定は出ません）。それより長い予定を出したいときは、`config.py` の `NOTION_LOOKBACK_DAYS` を大きくします。

## 3. ラズパイへの設置

部室のラズパイ（Raspberry Pi 3 Model A+）で、Webサーバーが自動で立ち上がるようにするまでの手順です。
共用のラズパイでの作業と配線は、Pi基盤担当が行うか立ち会います。

ここでは、ユーザー名を `admin`、リポジトリの場所を `/home/admin/dsc_dashboard` にします。
これを変えると、`deploy/dashboard.service` と水耕栽培の cron の設定（`apps/hydroponics/deploy/hydroponics_crontab.txt`）のパスも書き換えが必要になります。

### 用意するもの

- Raspberry Pi 3 Model A+
- microSDカード（16GB以上）と、PCに差すカードリーダー
- 電源（5V・2.5A、micro USB）。足りないと動作が不安定になります
- 部室のWi-Fiの名前（SSID）とパスワード

Pi 3A+ には有線LANの差し込み口がありません。Wi-Fiの設定は、OSを書き込むときに済ませておきます。

### (1) OSを書き込む

1. PCに [Raspberry Pi Imager](https://www.raspberrypi.com/software/) を入れて起動します。
2. デバイスは「Raspberry Pi 3」、OSは「Raspberry Pi OS (other)」の中の「Raspberry Pi OS Lite (64-bit)」、ストレージはmicroSDカードを選びます。
   メモリが512MBしかないので、デスクトップのない Lite 版を使います。
3. OSのカスタマイズ（「設定を編集する」）で、次の値を入れます。

   | 項目 | 値 |
   | --- | --- |
   | ホスト名 | 例：`dsc-pi`（iPadからは `http://dsc-pi.local:8000/` で開くことになります） |
   | ユーザー名とパスワード | ユーザー名は `admin`。パスワードは部内で決めて、Pi基盤担当が管理します |
   | Wi-Fi | 部室のWi-FiのSSIDとパスワード。国は `JP` |
   | ロケール | タイムゾーンは `Asia/Tokyo` |
   | SSH | 有効にする（パスワード認証） |

4. 書き込んだmicroSDカードをラズパイに差して、電源を入れます。初回の起動には数分かかります。

### (2) SSHでログインして、OSを準備する

同じWi-Fiにつないだ自分のPCから、ラズパイにログインします（WindowsはPowerShellで同じコマンドが使えます）。

```bash
ssh admin@dsc-pi.local
```

ラズパイで、次を順に実行します。

```bash
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y git python3-venv i2c-tools sqlite3
sudo raspi-config   # 「Interface Options」→「I2C」→「Yes」で、センサーをつなぐI2Cを有効にする
sudo reboot
```

再起動したらもう一度ログインし、`python3 --version` が 3.11 以上であることを確かめます。

### (3) リポジトリと仮想環境を用意する

```bash
cd ~
git clone https://github.com/Shun523/dsc_dashboard.git
cd dsc_dashboard
python3 -m venv --system-site-packages .venv
.venv/bin/pip install -r requirements.txt -r apps/hydroponics/requirements-pi.txt
```

- `--system-site-packages` は、OSに入っている `RPi.GPIO`（GPIOを動かすライブラリ）を仮想環境からも使うために付けます。
- インストールには数分以上かかります。
- 終わったら、`.venv/bin/python -c "import board"` と `.venv/bin/python -c "import RPi.GPIO"` がエラーなく終わるか確かめます。
  エラーになるときは、`apps/hydroponics/requirements-pi.txt` の最後の説明を見てください。

### (4) .env を作る

```bash
cp apps/dashboard/.env.example apps/dashboard/.env
nano apps/dashboard/.env
cp apps/hydroponics/.env.example apps/hydroponics/.env
nano apps/hydroponics/.env
```

- `apps/dashboard/.env`：Notionの3つの値を書きます（「2. Notion連携の準備」。PCの `.env` と同じ値でよい）。
- `apps/hydroponics/.env`：`HYDRO_USE_DUMMY=false` にします。ダミーの値を本番のDBに入れないためです。
  `HYDRO_STAGE`（生育段階）は `germination` のままにし、発芽したら栽培リーダーが書き換えます（[水耕栽培アプリのREADME](../hydroponics/README.md) の「生育段階の切り替え」）。
- nano では、`Ctrl + O` → `Enter` で保存、`Ctrl + X` で終了します。

### (5) Webサーバーを自動で起動する

`deploy/dashboard.service` を systemd に登録します。ラズパイの起動時に立ち上がり、落ちても5秒後に起動し直します。

```bash
sudo cp apps/dashboard/deploy/dashboard.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now dashboard
systemctl status dashboard
```

`active (running)` と出れば起動しています（`q` で表示を閉じます）。
部室のWi-FiにつないだiPadで `http://dsc-pi.local:8000/` を開き、ダッシュボードが出れば成功です。
最後に `sudo reboot` で再起動し、1〜2分後にもう一度開けることを確かめます。

### (6) センサーの収集を始める

1. ラズパイの電源を切ってから、センサーを配線します（[センサーのREADME](../hydroponics/sensors/README.md) の「配線と安全」）。
2. 電源を入れて `i2cdetect -y 1` を実行し、つないだセンサーのアドレス（BH1750は `23`、ADS1115は `48`、BME280は `76`）が表に出るか確かめます。
3. センサーごとに `.venv/bin/python -m apps.hydroponics.sensors.bme280` のように実行し、値が出るか確かめます。
4. 値が出たセンサーを `apps/hydroponics/sensors/__init__.py` の `PI_SENSORS` に登録して `main` に入れ、ラズパイで `git pull` します。
5. cron を登録します（[水耕栽培アプリのREADME](../hydroponics/README.md) の「ラズパイで5分ごとに動かす」）。

### (7) コードを更新したとき

```bash
cd ~/dsc_dashboard
git pull
.venv/bin/pip install -r requirements.txt -r apps/hydroponics/requirements-pi.txt  # requirements が変わったときだけ
sudo systemctl restart dashboard
```

cron で動く収集は、次の実行から新しいコードで動きます（再起動はいりません）。

### ログの見方

| 見たいもの | 場所・コマンド |
| --- | --- |
| Webサーバーの起動・停止の記録 | `journalctl -u dashboard -n 50` |
| ダッシュボードのエラー | `apps/dashboard/logs/app.log` |
| 水耕栽培の収集のエラー | `apps/hydroponics/logs/hydroponics.log` |
| cron が動いた記録 | `journalctl -u cron --since "1 hour ago"` |

## 4. 家から見られるようにする

ステップ5で追記します（Cloudflare Tunnel と Cloudflare Access）。
大学ネットワークの規程の確認と、ドメインの用意が済むまでは行いません。

## 5. パネルの追加方法

右側の枠に出す「パネル」は、次の4つを用意すると追加できます。
ここでは例として、文字を1行出すだけの「お知らせ」パネル（パネルID：`message`）を作ります。
パネルIDは英小文字とアンダースコア（`_`）で付けてください。

### (1) データを作る Python ファイル：`panels/message.py`

API が返すデータ（辞書）を作る関数 `get_data()` を書きます。

```python
# このファイルの役割：
#   お知らせパネルの API が返すデータを作ります。

def get_data():
    return {"text": "部室の鍵は18時までに返却してください"}
```

### (2) API の URL：`app.py`

`apps/dashboard/app.py` の先頭の import の並びにパネルのファイルを足し、
「API（JSONを返すURL）」の場所に関数を1つ足します。URL は必ず `/api/panels/<パネルID>` にします。

```python
from .panels import message
```

```python
@app.route("/api/panels/message")
def api_panel_message():
    return jsonify(message.get_data())
```

ブラウザで <http://127.0.0.1:8000/api/panels/message> を開き、JSON が表示されればここまで成功です。

### (3) 表示用のテンプレート：`templates/panels/message.html`

パネルの中身の HTML と、「API のデータをどう表示するか」を書きます。
`registerPanel("<パネルID>", 関数)` で登録した関数が、データを取るたび（初期値は1分ごと）に呼ばれます。
関数の `body` はこのパネルの中身の要素、`data` は (1) で作ったデータです。

```html
{# このファイルの役割：お知らせパネルの表示部分です。 #}
<p class="message-text"></p>
<script>
  registerPanel("message", function (body, data) {
    body.querySelector(".message-text").textContent = data.text;
  });
</script>
```

> 文字を画面に入れるときは `innerHTML` ではなく `textContent` を使ってください。
> データに `<` などが入っていても、そのまま文字として表示されて安全です。

### (4) 枠に登録する：`config.py`

`PANELS` の、表示したい枠の `None` を書き換えます。

```python
PANELS = [
    None,  # 準備中
    {"id": "message", "title": "お知らせ"},
    None,  # 準備中
]
```

サーバーを起動し直して画面を開くと、枠2に「お知らせ」が表示されます。

データの取得に失敗したとき（API がエラーを返した、サーバーが止まった など）は、
前回の表示を残したまま、パネルの右上に「最終更新 14:30」のように最後に成功した時刻が赤字で出ます。
1つのパネルが失敗しても、ほかのパネルには影響しません。

### 独立したアプリの要約を表示する

独立アプリの要約APIを使う場合は、上の(1)(2)の代わりに `PANELS` へ `api_url` を設定します。
`detail_url` があればパネル全体がリンクになり、同じタブでそのアプリを開きます。
水耕栽培では `api_url` を `/apps/hydroponics/api/summary`、
`detail_url` を `/apps/hydroponics/?from=dashboard` に設定しています。
アプリが提供する表示部品がある場合は、`view_script_url` と `view_style_url` も登録できます。
設定するURLは共通入口から到達できる同じサイトのパスにしてください。

## 6. センサーの追加方法

センサーの値を読む `read()` の書き方は、[水耕栽培アプリのセンサーREADME](../hydroponics/sensors/README.md) を見てください。
収集と保存は水耕栽培アプリが担当します。

## 7. よくあるトラブルと対処

| 症状 | 確認すること |
| --- | --- |
| `python app.py` で `Address already in use` と出る | ポート8000番がほかのアプリで使われています。そのアプリを止めるか、`waitress-serve --host=127.0.0.1 --port=8002 app:application` で別の番号を使ってください |
| `ModuleNotFoundError: No module named 'flask'` | 仮想環境が有効になっていません。`source .venv/bin/activate`（Windowsは `.venv\Scripts\Activate.ps1`）を実行してください |
| 画面の時計が止まっている・更新されない | ブラウザで再読み込みしてください。直らなければ、ブラウザの開発者ツールの「コンソール」に赤いエラーが出ていないか見てください |
| パネルに「データを取得できません」と出る | ブラウザでそのパネルのAPIを直接開き、エラーになっていないか確認してください。URLは `config.py` の `PANELS` に `api_url` があればその値（水耕栽培は `/apps/hydroponics/api/summary`）、なければ `/api/panels/<パネルID>` です。サーバー側のエラーは `logs/app.log` とターミナルに出ます |
| カレンダーの下に「Notionが未設定です」と出る | `apps/dashboard/.env` があり（リポジトリのルートに置いても読まれません）、`NOTION_TOKEN` と `NOTION_DATABASE_ID` が書かれているか確認してください。書き換えたらサーバーを起動し直します |
| カレンダーに「予定を取得できません」と出る | `logs/app.log` を開き、最後のほうのエラーを見てください。よくある原因は下の3つです |
| ログに `Could not find database` / `object_not_found` | データベースIDが違うか、インテグレーションをデータベースに接続していません（「2. Notion連携の準備」の(2)(3)） |
| ログに `API token is invalid` / `unauthorized` | `NOTION_TOKEN` が違います。コピーし直すか、再発行してください |
| ログに `プロパティ「〜」がありません` / `Could not find property` | Notionの列名と `config.py` の `NOTION_TITLE_PROPERTY` / `NOTION_DATE_PROPERTY` / `NOTION_VISIBILITY_PROPERTY` が一致していません |
| 予定が出ない（エラーもない） | その予定に日付が入っているか、日付の列が `NOTION_DATE_PROPERTY` の列か、「部内カレンダー」が「表示しない」になっていないか確認してください。Notionに足したばかりなら、最大15分待つか再読み込みしてください |
| カレンダーをタップしてもNotionが開かない | `.env` の `NOTION_CALENDAR_OPEN_URL` が空になっていないか確認してください。iPadでSafariが開いてしまうときは `notion://` で始まる形にします |
| 追加したパネルで `TemplateNotFound` エラーになる | `templates/panels/<パネルID>.html` のファイル名と、`config.py` の `id` が一致しているか確認してください |
| iPadで `http://<ホスト名>.local:8000/` が開けない | ラズパイで `systemctl status dashboard` が `active (running)` か確認してください。動いていれば、iPadとラズパイが同じWi-Fiにつながっているか確認します。`.local` の名前で開けないときは、ラズパイで `hostname -I` を実行し、出てきたIPアドレス（例：`http://192.168.0.20:8000/`）で開きます。それでも開けないときは、Wi-Fiが端末どうしの通信を止めていないか、Wi-Fiの管理者に確認してください |
| `systemctl status dashboard` が `failed` になる | `journalctl -u dashboard -n 50` で原因を見てください。よくある原因は、ユーザー名やリポジトリの場所が `deploy/dashboard.service` と違う、仮想環境にライブラリが入っていない、の2つです |
| ラズパイの動作が不安定・勝手に再起動する | 電源が足りていない可能性があります。5V・2.5A の電源を使ってください。`vcgencmd get_throttled` が `throttled=0x0` 以外なら、電圧不足が起きた記録があります |
