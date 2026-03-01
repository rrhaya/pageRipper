# pageRipper (MVP)

`pageRipper` は、**ログイン済みの既存Chrome**（Remote Debugging有効）に接続し、Kindleライクなページャーを自動でページ送りしながらスクリーンショットを保存し、最後に1つのPDFへ結合するCLIです。

## スコープ (MVP)

- 実装済み: `SHOT` モードのみ
- 未実装: `PRINT` / `AUTO` / `OCR`
- 認証回避はしない（ログインはユーザーがChromeで実施）

## セットアップ

```bash
npm install
npm run build
```

## 1コマンド実行 (推奨)

```bash
npm run shot
```

このコマンドは次を自動実行します。

1. `http://127.0.0.1:<port>/json/version` に接続できるか確認（CDP生存確認）
2. 未起動なら、Remote Debugging付きの専用Chromeを起動
3. `pageripper run`（SHOT）を実行

オプション付き実行:

```bash
npm run shot -- --config ./profiles/sample.yaml --max-pages 50 --debug-port 9222
```

## ChromeをRemote Debugging付きで起動 (macOS)

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/pageRipper-profile
```

1. 上記Chromeで対象サイトを開く
2. 通常の手順でログインする
3. 対象ビューアのタブを表示したまま、下記コマンドを実行

## 実行

```bash
node dist/cli.js run --config ./profiles/sample.yaml --debug-port 9222
```

`npm link` 後は次でも実行できます:

```bash
pageripper run --config ./profiles/sample.yaml --debug-port 9222
```

## CDP生存確認とは

CDP（Chrome DevTools Protocol）の接続口が実際に使えるかを、次のURLで確認することです。

```text
http://127.0.0.1:9222/json/version
```

ここが応答すれば `connectOverCDP` で既存Chromeに接続できます。応答しない場合は、Chromeが `--remote-debugging-port` なしで起動されています。

## SHOT と SHOT以外の違い

- `SHOT`（実装済み）:
  - 画面をそのまま `page.screenshot()` で保存
  - ビューアの表示状態に依存（UIが写る）
- `PRINT`（未実装）:
  - ページの印刷経路（`page.pdf()` や print UI）を使う想定
  - UIが消える可能性が高いが、サイト側制限の影響を受けやすい
- `AUTO`（未実装）:
  - まず `PRINT` を試し、失敗時に `SHOT` にフォールバック
  - 成功率と画質のバランスを取るモード
- `OCR`（未実装）:
  - 画像から文字抽出を行う後処理
  - 誤認識や処理時間、言語モデル管理が別途必要

## CLIオプション

- `--config <path>` 必須
- `--debug-port <number>` 既定値 `9222`
- `--mode <SHOT>` 既定値 `SHOT`
- `--max-pages <number>` 既定値 `600`
- `--log-level <level>` 既定値 `info`

`detection` の推奨値:
- `timeoutMs`: ページ送り後の変化待ち上限
- `initialWaitMs`: 開始直後にローディングが落ち着くまで待つ上限
- `settleMs`: 変化検出後、画面が安定したとみなす連続静止時間

## 設定ファイル

サンプル: `profiles/sample.yaml`

```yaml
job:
  name: "my-book"
  outputDir: "./output"
browser:
  debugPort: 9222
  tabMatch:
    type: "titleContains"
    value: "Kindle"
navigation:
  type: "key"
  key: "ArrowRight"
detection:
  type: "hashRegion"
  hashRegion: { x: 0.15, y: 0.12, w: 0.70, h: 0.76 }
  repeatThreshold: 5
  timeoutMs: 5000
  initialWaitMs: 15000
  settleMs: 700
capture:
  mode: "SHOT"
  shot: { scale: 1 }
limits:
  maxPages: 600
```

## 想定出力ツリー

```text
output/
  20260217-104530/
    manifest.json
    run.log
    output.pdf
    pages/
      0001.png
      0002.png
      0003.png
      ...
```

## 停止条件

- `max-pages` 到達
- 画面変化が `repeatThreshold` 回連続で検出されない
- `Ctrl+C`（SIGINTで安全停止）

## 拡張ポイント (TODO)

- `ClickNavigator` の追加（`navigation.type: "click"`）
- `AUTO` モード（`PRINT` 失敗時に `SHOT` フォールバック）
