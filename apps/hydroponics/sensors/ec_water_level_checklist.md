# ECと水位センサーを使い始めるときにやること

水位センサーとTDSセンサー（EC。DFRobot SEN0244）を、5分ごとの記録に加えるまでの作業リストです。
上から順に進め、終わったら `[ ]` を `[x]` にしてコミットしてください。

## 決めたこと（2026-12-11）

- 水位センサーとTDSセンサーは、**どちらもタンクに入れたままにする**。
- どちらも液に電流を流して測るので、**同時には通電しない**。どちらもGPIOから電源を入れ、測るときだけ通電する。
  - 水位センサーはGPIO17（11番ピン）、TDSセンサーはGPIO27（13番ピン）。
  - `collect.py` はセンサーを1つずつ順に読むので、`read()` の中で電源を入れて読み、読んだら切っていれば、2つが同時に通電することはない。
- うまくいくかは、ADS1115を交換してから実物で確かめる（3・4）。だめだったときの代わりの方法も、それぞれに書いてある。

## 今の状態（2026-12-11）

| もの | 状態 |
| --- | --- |
| ADS1115 | 壊れている。水位とECはまだ読めない |
| TDSセンサーの配線 | ＋が3.3V（1番ピン）のまま。GPIO27に変える（1） |
| `water_level.py` | ある。電圧からcmへの換算が仮の式（電圧×2.5）なので、まだ登録していない |
| `ec.py` | まだない。部員が書く予定 |
| ライブラリ | ラズパイの `.venv` に `requirements-pi.txt` の全部（Blinka・ads1x15）が入っているかは未確認 |

## 1. 準備

- [ ] ADS1115を新しいものに交換する。電源を切ってから付け替え、`i2cdetect -y 1` で `48` が出ることを確かめる。
- [ ] TDSセンサーの＋の線を、3.3V（1番ピン）からGPIO27（13番ピン）に差し替える（[配線図](wiring.svg)）。これも電源を切ってから。
- [ ] 置き方を確かめる。
  - 水位センサーとTDSのプローブは、タンクの両端など、できるだけ離す。
  - TDSセンサーの基板とコネクターはタンクより上に置く（防水ではない）。プローブは容器の壁に近づけすぎない。
  - 水位センサーは、満水位から、`growing` の目標（満水の半分）の少し下までが電極の範囲に入る高さに付ける（仕様書の第5章）。
- [ ] ラズパイの `.venv` にライブラリが入っているか確かめる。3つとも OK と出ればよい。

  ```bash
  cd ~/dsc_dashboard
  .venv/bin/pip install -r requirements.txt -r apps/hydroponics/requirements-pi.txt
  .venv/bin/python -c "import board; print('board OK')"
  .venv/bin/python -c "import RPi.GPIO; print('GPIO OK')"
  .venv/bin/python -c "from adafruit_ads1x15 import ads1115; print('ADS OK')"
  ```

- [ ] ECの校正液（1413 µS/cm、707ppm）を用意する。

## 2. 水位センサー（担当：水位センサーの担当）

- [ ] `.venv/bin/python -m apps.hydroponics.sensors.water_level` で値が出ることを確かめる（今は仮の式なので、cmとしては正しくない）。
- [ ] 換算表を作る。水位を3段階以上変えて、そのときの電圧とcm（定規で測った底からの高さ）を記録する。
- [ ] 換算表を `config.py` の `HYDRO_WATER_LEVEL_TABLE` に書き、`water_level.py` の仮の式（電圧×2.5）を、この表で換算するように直す。表の間は直線でつなぎ、表の範囲の外は例外にする（仕様書の第5章）。`HYDRO_WATER_LEVEL_TABLE` はまだ `config.py` にないので、足す。
- [ ] キットの満水位と底面積を測り、`config.py` に書く。計量カップで3Lと4Lを入れたときの水位を測る。
  - `HYDRO_FULL_LEVEL_CM`：4Lのときの高さ。
  - `HYDRO_TANK_AREA_CM2`：1000 ÷（4Lのときの高さ − 3Lのときの高さ）。まだ `config.py` にないので、足す。
- [ ] 完了の目安：水位を3段階以上変えたとき、換算した値が定規の値と±0.5cm以内。

## 3. ECセンサー（担当：`ec.py` を書く部員）

- [ ] **電源を入れてから値が落ち着くまでの時間を測る**。校正液か培養液にプローブを入れて、ルートで次を実行する。電源を入れてから30秒間、0.5秒ごとにA0の電圧を表示する。値の変化が止まるまでの秒数を記録する。

  ```bash
  .venv/bin/python - <<'EOF'
  import time
  import RPi.GPIO as GPIO
  import board
  import busio
  import adafruit_ads1x15.ads1115 as ADS
  from adafruit_ads1x15.analog_in import AnalogIn

  POWER_PIN = 27
  GPIO.setmode(GPIO.BCM)
  GPIO.setup(POWER_PIN, GPIO.OUT)
  try:
      chan = AnalogIn(ADS.ADS1115(busio.I2C(board.SCL, board.SDA)), ADS.P0)
      GPIO.output(POWER_PIN, GPIO.HIGH)
      start = time.monotonic()
      while time.monotonic() - start < 30:
          print(f"{time.monotonic() - start:5.1f}秒  {chan.voltage:.4f} V")
          time.sleep(0.5)
  finally:
      GPIO.output(POWER_PIN, GPIO.LOW)
      GPIO.cleanup(POWER_PIN)
  EOF
  ```

- [ ] **GPIOからの電源で値が変わらないか確かめる**。同じ液で、上のコマンドの最後の値を2つの配線で比べる。
  - ＋をGPIO27（13番）につないだとき。
  - ＋を3.3V（1番）につないだとき。
  - 差が大きいときは、GPIOの電圧が足りていない。トランジスタで3.3Vを切り替える回路にするので、Pi基盤担当に相談する。
- [ ] `ec.py` を書く。約束ごとは [README](README.md) と仕様書の第5章。特に次の点を守る。
  - GPIO27で電源を入れる → 測った秒数だけ待つ → A0を読む → 電源を切る、の順にする。失敗したときも、`finally` で電源を必ず切る（`water_level.py` と同じ形）。
  - 1回の `read()` は10秒以内に終える。
  - 電圧をTDS（ppm）に換算し、EC（mS/cm）＝ TDS ÷ 500 にする。
  - 液温（`water_temp.read()`）で25℃の値に補正する。液温が読めないときは、ECも例外にする。
  - 返す値は `metric` が `ec`、`label` が `EC`、`unit` が `mS/cm`。
- [ ] 校正液で校正する（メーカーのサンプルコードの手順）。
- [ ] 完了の目安：校正液に対して±10%以内。

## 4. 2つを同じタンクに入れても大丈夫か確かめる

電源を切っていても、電極は液の中でGNDにつながっているので、片方を測るときにもう片方へ電流が少し流れて値がずれることがあります。2と3が終わってから確かめます。

- [ ] ECへの影響：水位センサーを液から出したときと入れたときで、ECを5回ずつ測り、平均を比べる。
- [ ] 水位への影響：TDSのプローブを液から出したときと入れたときで、水位を5回ずつ測り、平均を比べる。
- [ ] 差が、センサーの誤差（ECは±0.2 mS/cm、水位は±0.5cm）より十分小さければ、そのままでよい。
  - 差が大きいときは、まず2つをもっと離して置き、もう一度比べる。
  - それでも大きいときは、ECの信号を絶縁する部品（DFRobot の Gravity: Analog Signal Isolator など）を入れるか、ECを間欠測定（7）にする。

## 5. 登録して、5分ごとに記録する

- [ ] `sensors/__init__.py` の `PI_SENSORS` に `water_level` と `ec` を足す。
- [ ] `config.py` の `HYDRO_EXPECTED_METRICS` に `water_level` と `ec` を足す。`PI_SENSORS` と食い違うと、テスト（`test_registered_pi_sensors_match_the_expected_metrics`）が失敗する。
- [ ] `tests/test_pi_sensors.py` の `EXPECTED` に `ec` を足す（`water_level` はもうある）。
- [ ] PCで `pytest` が通ることを確かめてから、プルリクエストを作って `main` に入れる。
- [ ] ラズパイで `git pull` し、`sudo systemctl restart dashboard` を実行する。
- [ ] 15分後に、計測時刻ごとに6件ずつ（気温・湿度・照度・水温・水位・EC）記録されていることを確かめる。

  ```bash
  sqlite3 apps/hydroponics/data/hydroponics.db \
    "SELECT measured_at, COUNT(*) FROM sensor_readings GROUP BY measured_at ORDER BY measured_at DESC LIMIT 4;"
  ```

## 6. 判定で決めること（栽培リーダー）

- [ ] ECの測定範囲：SEN0244 は EC 約2.0 mS/cm までしか測れない。本葉〜収穫期の注意の範囲（〜2.5 mS/cm）の上側を、判定と表示でどう扱うかを決める（仕様書の第16章）。
- [ ] 水位のしきい値（今は仮の数字）を、満水位を測った値に合わせて決める（仕様書の第8章）。

## 7. 使い始めてから（2週間に1回）

- [ ] ECのプローブを校正液に浸けて、値がずれていないか確かめる。
- [ ] 水位センサーの電極に、変色や欠けがないか見る。
- 傷みが大きいとき：
  - **EC**：入れたままをやめて、間欠測定にする。作物当番が1日1回プローブを浸けて `.venv/bin/python -m apps.hydroponics.collect --sensor ec` で測る。`config.py` で、`ec` を `HYDRO_EXPECTED_METRICS` から外し、`HYDRO_MANUAL_METRICS` に入れる。
  - **水位センサー**：消耗品なので交換する。換算表を作り直す。

## 8. 終わったら直す文書

- [ ] [README](README.md) の「各センサーのメモ」に、TDSセンサーと水位センサーの型番・配線の写真・動作確認の手順を書く。
- [ ] 仕様書の第16章の「ECセンサーの電源」「EC電極の使い方」の行を、確かめた結果に合わせて直す。
- [ ] [README](README.md) の表の `ec.py`（まだない）を直す。
