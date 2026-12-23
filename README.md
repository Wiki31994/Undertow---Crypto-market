# Undertow

Real-time crypto order flow charts on your own computer. It uses only free public Binance USDⓈ-M futures data: no account, no API key, no orders.

## Install (once)

1. Install Node.js 22.18 or newer from https://nodejs.org (the "LTS" button is fine).
2. Put this folder where you want to keep it.

## Start

Double-click **start.bat**. The first start installs and builds the app, which takes a minute or two. Your browser then opens http://localhost:3000.

Keep the black window open while you use the app. Close it to stop. Recording also stops when it closes.

By hand instead, in a terminal inside this folder:

    npm install
    npm run build
    npm start

## Using it

- **Coins:** click the box at the top left, or press `/`, and type a name. ☆ adds a favourite. PEPE is listed as 1000PEPE.
- **Footprint:** press *Footprint* to zoom in to the numbers and *Candles* to zoom out. Left number = sold into bids, right = bought from asks. Outlined row = POC. Edge marks = imbalances, thick marks = stacked.
- **Layers:** every layer has a switch, with its settings beside it. Empty number boxes mean automatic.
- **Heatmap:** brighter violet (darker in light mode) = more resting orders. Blank means nothing was recorded. Use *Record* to keep saving a coin while the page is closed.
- **Levels:** ● filled and ○ pulled are estimates.
- **Drawings:** tools on the left. Click to select, drag to move, Delete to remove. The last tool draws a volume profile over the range you drag.
- **Alerts:** work while the page is open, for the coin on screen. Click the page once so the browser allows sound.
- **Light mode:** switches between light and dark colours.
- **Data saver:** slower updates, at most 1 hour of trade history, less data.

## Good to know

- Binance only gives out the last 48 hours of trades and limits how fast they can be fetched. Newest candles fill first. BTC needs roughly 1.5 minutes per hour of history the first time; after that it comes from disk.
- Candles without all their trades are marked "incomplete". Profiles that use candles instead of trades are marked "approximate".
- The exchange groups trades over 100 ms, so one candle's trade volume can differ slightly from Binance's candle and the next one offsets it. The status bar shows the difference.
- The liquidation feed is a sample: at most the largest one per second for each coin.
- The first order book snapshot covers 1000 prices each side. Levels further away appear as they change.
- Everything is stored in the `data` folder (trade cache up to 1.5 GB and 3 days, recordings up to the limit you set) and in your browser (settings, drawings, alerts).

## Checks

    npm test                                  calculations, book syncing, reconnects
    npm run check:volume -- BTCUSDT SOLUSDT   trades compared with Binance candles (app must be running)
    node tests/live-book-check.ts BTCUSDT     order book compared with Binance snapshots (app must be running)

Charts use [TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/) (Apache 2.0).
