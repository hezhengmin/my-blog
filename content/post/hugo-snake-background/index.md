---
title: "替 Hugo 部落格加上貪吃蛇背景：Canvas 繪圖、自動尋路與空白鍵接手遊玩"
date: 2026-12-27T00:00:00+08:00
draft: false
slug: "hugo-snake-background"
description: "在 Hugo Stack 主題加入一條會自己找蘋果的貪吃蛇背景：用三個檔案掛上 Canvas，說明預先繪製的圖層、BFS 尋路、手動模式與計分，以及推上 GitHub Pages 時遇到的 Hugo 版本問題。"
categories: ["前端技術", "網站建置"]
tags: ["Hugo", "JavaScript", "Canvas", "SCSS", "GitHub Pages"]
---

這個部落格的背景現在有一條蛇。牠平常會自己找蘋果吃，在文章卡片後面慢慢爬；按下空白鍵就換你用方向鍵操作，吃到蘋果會計分，按 ESC 再把控制權還給牠。用電腦閱讀的話，現在就可以按空白鍵試試。

起因是在 Luma 的活動頁面看到貪吃蛇佈景主題，覺得放在部落格當背景很合適。我沒有取用它的程式，只從畫面觀察它的行為（格線、每 100 毫秒走一格、空白鍵接手），再針對 Hugo 的 Stack 主題重寫一份。

本文以 2026 年 12 月的環境為例：本機 Hugo v0.167.0 extended、hugo-theme-stack v4.0.3，以 GitHub Actions 部署到 GitHub Pages。文中的程式碼是節錄，完整版本在本站的 GitHub 儲存庫：[snake-bg.js](https://github.com/hezhengmin/my-blog/blob/master/assets/js/snake-bg.js)、[custom.scss](https://github.com/hezhengmin/my-blog/blob/master/assets/scss/custom.scss) 與 [footer/custom.html](https://github.com/hezhengmin/my-blog/blob/master/layouts/_partials/footer/custom.html)。圖片擷取自本機預覽畫面。

## 一、成品與操作方式

![深色模式下的自動模式，綠色的蛇從文章卡片後方經過](images/01-auto-dark.png)

平常是自動模式：蛇和蘋果畫得很淡，不影響閱讀，除了空白鍵以外不處理任何按鍵。按下空白鍵進入手動模式，背景變清楚、卡片變得更透明，畫面下方出現分數列。

![手動模式，畫面下方出現分數列，蛇和蘋果變得清楚](images/02-manual-dark.png)

| 按鍵 | 自動模式 | 手動模式 |
|---|---|---|
| 空白鍵 | 開始手動模式 | 遊戲結束後再玩一局 |
| 方向鍵、WASD | 不處理，維持瀏覽器原本的行為 | 轉向 |
| ESC | 不處理 | 回到自動模式 |

手動模式撞到畫面邊緣或自己的身體就結束；結束後 6 秒內沒有按空白鍵再玩，會自動回到自動模式。最高分存在瀏覽器的 `localStorage`，重新整理後還在。手機沒有實體鍵盤，只會看到自動模式。

## 二、只需要三個檔案

Stack 主題預留了擴充點，不必修改主題本身，在自己的專案放三個檔案即可：

| 檔案 | 負責的事情 |
|---|---|
| `layouts/_partials/footer/custom.html` | 把腳本掛進每一頁 |
| `assets/js/snake-bg.js` | 建立畫布、遊戲邏輯、鍵盤操作 |
| `assets/scss/custom.scss` | 顏色、透明度、畫布位置與半透明卡片 |

```mermaid
flowchart LR
    A["footer/custom.html：輸出 script 標籤"] --> B["snake-bg.js：建立畫布、執行遊戲"]
    C["custom.scss：顏色、透明度、版面"] -->|提供 CSS 變數| B
```

主題的 `footer/custom.html` 原本是空檔案，會被 `footer/include.html` 引入；`custom.scss` 則在主題樣式的最後被 `@import`。專案裡放了同名檔案，Hugo 會優先採用專案的版本。

Stack v4 的 partial 放在 `layouts/_partials/`，資料夾名稱前面有底線。我在 Hugo v0.167.0 實測，放在舊的 `layouts/partials/` 同樣會生效，不過跟著主題使用新路徑比較不容易混淆。

## 三、把腳本掛進每一頁

`layouts/_partials/footer/custom.html` 只有幾行：

```go-html-template
{{- with resources.Get "js/snake-bg.js" -}}
    {{- $snake := . | minify | fingerprint -}}
    <script src="{{ $snake.RelPermalink }}" defer></script>
{{- end -}}
```

- `resources.Get` 從 `assets/` 讀取檔案，交給 Hugo 的資源管線處理。
- `minify` 壓縮程式碼；`fingerprint` 在檔名加上內容雜湊，內容一改檔名就跟著變，訪客不會拿到快取裡的舊版。
- `.RelPermalink` 會帶上網站的子路徑。本站部署在 `/my-blog/` 底下，網址不能自己寫死成 `/js/…`。
- `defer` 讓腳本不阻擋頁面解析。
- 用 `with` 包起來，檔案不存在時整段略過，不會讓建置失敗。

正式建置（`hugo --minify`）輸出的標籤長這樣，雜湊值會隨內容改變：

```html
<script src=/my-blog/js/snake-bg.min.b146f50e6f26….js defer></script>
```

## 四、把畫布放在內容後面

腳本一開始會建立 `<canvas class="snake-bg" aria-hidden="true">`，插到 `<body>` 的最前面，位置交給 CSS 決定：

```scss
.snake-bg {
    position: fixed;
    top: 0;
    left: 0;
    z-index: -1;
    width: 100%;
    height: 100vh;
    height: 100lvh;
    opacity: var(--snake-opacity);
    pointer-events: none;
    transition: opacity 0.3s ease;
}
```

- `z-index: -1`：畫布排在一般內容後面，但仍在頁面底色前面。
- `pointer-events: none`：滑鼠事件直接穿過畫布，不影響點擊與選取文字。
- `100lvh`：手機瀏覽器網址列收合後的最大高度。畫布尺寸固定，棋盤不會因為捲動時網址列伸縮而重新開始。前一行的 `100vh` 是給不支援 `lvh` 的瀏覽器使用的後備值。
- `aria-hidden="true"`：畫布純屬裝飾，讓螢幕閱讀器略過。

Stack 的版面幾乎被卡片佔滿，蛇爬到卡片後面就看不見了，所以另外把大面積的卡片改成半透明。主題的卡片底色來自 `--card-background` 這個 CSS 變數，在這些元素上覆寫變數即可：

```scss
:root {
    --snake-card-background: rgba(255, 255, 255, 0.72);

    &[data-scheme="dark"] {
        --snake-card-background: rgba(66, 66, 66, 0.75);
    }
}

.article-list article,
.article-list--compact,
.article-list--tile article,
.main-article,
.section-card,
.pagination,
.widget-archive--list,
.widget--toc,
.tagCloud-tags,
.search-form {
    --card-background: var(--snake-card-background);
}
```

![淺色模式下的自動模式，蛇身經過半透明卡片後方](images/03-auto-light.png)

這樣做有一個副作用：文章裡的「複製程式碼」按鈕和流程圖工具列也用 `--card-background` 當底色，而且會繼承 `.main-article` 上被覆寫的值。按鈕變成半透明之後，底下的程式碼會透出來。解法是先在 `:root` 把主題原本的顏色存成另一個變數，再讓這些小元件用回它：

```scss
:root {
    --snake-card-solid: var(--card-background);
}

.copyCodeButton,
.mermaid-toolbar {
    --card-background: var(--snake-card-solid);
}
```

`--snake-card-solid` 是在 `:root` 上解析的，那裡的 `--card-background` 還是主題的原值，深淺色切換時也會跟著變。

## 五、用 Canvas 畫出格線、蛇和蘋果

### 座標一律用裝置像素

Windows 的顯示比例常設成 125% 或 150%。如果用 CSS 像素畫圖，再讓瀏覽器放大，方塊邊緣會模糊。所以畫布的實際像素設成「CSS 尺寸 × `devicePixelRatio`」，格子邊長也取整數的裝置像素（以下略去部分程式）：

```js
const dpr = window.devicePixelRatio || 1;
const width = Math.round(canvas.clientWidth * dpr);
const height = Math.round(canvas.clientHeight * dpr);

canvas.width = width;
canvas.height = height;
cell = Math.max(4, Math.round(CELL * dpr)); // CELL = 20
```

之後所有座標都是格子邊長的整數倍，每個方塊都落在完整的像素上。

### 不會變的東西先畫到畫面外的畫布

格線、蛇頭與蘋果的光暈、蘋果貼圖都不會隨時間改變。這些圖層只在視窗尺寸或配色改變時重畫一次，存在不顯示的 `<canvas>`（offscreen canvas）裡；每一幀只需要 `drawImage` 貼上去，不必重畫上百條格線或重算漸層。

### 蘋果是一張 10×10 的點陣圖

```js
// R 果肉、H 反光、D 陰影、S 梗、L 葉子
const APPLE = [
    '.....S.LL.',
    '....S.LL..',
    '..RRSRRR..',
    '.RRRRRRRR.',
    'RRHHRRRRRR',
    'RRHRRRRRRD',
    'RRRRRRRRRD',
    'RRRRRRRRDD',
    '.RRRRRRDD.',
    '..RRR.DD..',
];
```

每個字元代表一個點，放大成剛好一格大的貼圖。格子邊長不一定是 10 的倍數（顯示比例 125% 時是 25 像素），所以每個點的邊界用 `Math.round(i * cell / 10)` 取整數，蘋果才會佔滿一格而且邊緣銳利。

![以三倍像素密度擷取的手動模式特寫，蛇頭有一對朝向前進方向的眼睛，蛇身越靠近尾巴越透明](images/04-closeup.png)

### 顏色跟著深淺色主題走

顏色不寫在 JavaScript 裡，而是從 CSS 變數讀取：

```js
function readColors() {
    const css = getComputedStyle(canvas);
    const get = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    colors = {
        body: get('--snake-body', '#7bc47f'),
        food: get('--snake-food', '#ef5350'),
        grid: get('--snake-grid', 'rgba(128, 128, 128, 0.06)'),
        eye: get('--body-background', '#303030'),
    };
}
```

Stack 切換深淺色時會改變 `<html>` 的 `data-scheme` 屬性。用 `MutationObserver` 監看這個屬性，變了就重新讀取顏色並重畫圖層，蛇和蘋果會跟著換色。

## 六、遊戲迴圈：畫面 30fps，蛇每 100 毫秒走一格

```js
function frame(now) {
    rafId = requestAnimationFrame(frame);
    const elapsed = now - lastFrame;
    if (elapsed < FRAME_MS - 2) return;
    lastFrame = now;

    if (playable) {
        if (!deadAt) {
            // 移動速度跟畫面更新率脫鉤;切回分頁時最多補 250ms,不會瞬間暴衝
            stepDebt += Math.min(elapsed, 250);
            while (stepDebt >= STEP_MS && !deadAt) {
                stepDebt -= STEP_MS;
                step(now);
            }
        } else if (manual) {
            if (now - deadAt >= GAME_OVER_MS) exitManual();
        } else if (now - deadAt >= FADE_MS) {
            reset();
        }
    }
    draw(now);
}
```

- **畫面上限 30fps**：背景動畫不需要跟著 144Hz 的螢幕每秒畫 144 次，距離上一幀不到 33 毫秒就直接略過。
- **移動與畫面脫鉤**：把經過的時間累積在 `stepDebt`，每滿 100 毫秒走一格。不論螢幕更新率多少，蛇的速度都一樣。
- **最多補 250 毫秒**：畫面卡住一陣子再恢復時，不會一口氣補走幾十步。
- **分頁在背景時暫停**：監聽 `visibilitychange`，分頁隱藏就取消 `requestAnimationFrame`，回來再繼續。
- **尊重「減少動態效果」**：系統開啟 `prefers-reduced-motion` 時，自動模式只畫一張靜止畫面；按空白鍵仍然可以手動遊玩。

## 七、自動模式：用 BFS 找最近的蘋果

棋盤上的每一格用一個整數 `y * cols + x` 表示，另外用一個 `Uint8Array` 記錄哪些格子被蛇身佔住。尋路是標準的廣度優先搜尋（BFS）：

```js
function findPath() {
    if (!foods.length) return null;
    const total = cols * rows;
    const isFood = new Uint8Array(total);
    for (const food of foods) isFood[food.index] = 1;

    const head = snake[snake.length - 1];
    const from = new Int32Array(total).fill(-1);
    const queue = new Int32Array(total);
    const offset = Math.floor(Math.random() * 4); // 每次換個起始方向,路線才不會千篇一律
    let read = 0;
    let write = 0;
    queue[write++] = head;
    from[head] = head;

    while (read < write) {
        const current = queue[read++];
        if (isFood[current]) {
            const route = [];
            for (let at = current; at !== head; at = from[at]) route.push(at);
            return route.reverse();
        }
        for (const next of freeNeighbors(current, offset)) {
            if (from[next] !== -1) continue;
            from[next] = current;
            queue[write++] = next;
        }
    }
    return null;
}
```

- BFS 從蛇頭一圈一圈往外擴散，第一個碰到的蘋果就是步數最少的那一顆，不必先決定要追哪一顆。
- `from` 記錄每一格是從哪一格走過來的，找到蘋果後往回走就得到整條路徑。
- 路徑算出來之後照著走完，吃到蘋果才重新計算，不必每一步都搜尋。
- 找不到通往蘋果的路時，改成「往空間最大的方向走」：對蛇頭的每個相鄰空格做一次填充搜尋（flood fill），數數看從那裡還能走到幾格，選最多的那一邊。

### 尾巴讓出來的那一格可以走

蛇每走一步，尾巴會往前收一格。所以「下一格被蛇身佔住」不一定是撞到，如果那一格剛好是尾巴，而且這一步沒有變長，就可以走：

```js
const eaten = foods.findIndex((food) => food.index === next);
const grows = eaten >= 0 && (manual || snake.length < MAX_LENGTH);

// 尾巴這一步會讓出來的那格可以走,其他被蛇身佔住的格子不行
const hitsBody = next >= 0 && occupied[next] && (grows || next !== snake[0]);
```

### 為什麼自動模式最長只到 60 節

只會找最短路徑的蛇不會替自己留退路，長到一定程度就會把自己圍死。我把 `requestAnimationFrame` 換成假的時鐘來快轉，在 1280×800 的視窗（63×40 格）各跑三次、每次模擬 20 分鐘：

| 設定 | 結果 |
|---|---|
| 不限制長度 | 三次各撞死一次（第 11.1、16.8、18.6 分鐘），當時長度為 286、351、402 節 |
| 最長 60 節（目前的設定） | 三次共 36,000 步，沒有撞死，蛇身沒有重疊 |

背景也不適合塞滿一條幾百節的蛇，所以自動模式長到 60 節就不再變長，吃到蘋果只會換一顆新的。手動模式沒有這個上限。

## 八、手動模式：按鍵攔截、轉向佇列與計分

### 不要搶走打字的按鍵

空白鍵原本的功能是往下捲一頁，方向鍵是捲動頁面。背景動畫不應該干擾這些操作，所以攔截按鍵之前要先過濾：

```js
function isBusyTarget(target) {
    return target instanceof Element
        && (target.isContentEditable
            || target.closest('input, textarea, select, button, summary, [role="button"], dialog[open]'));
}

function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (!playable || isBusyTarget(event.target)) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

    if (!manual) {
        if (key === ' ' && !event.repeat) {
            event.preventDefault();
            enterManual();
        }
        return;
    }

    // 手動模式中,這些鍵歸遊戲用,不讓它們捲動頁面
    if (key === 'Escape') {
        event.preventDefault();
        exitManual();
    } else if (key === ' ') {
        event.preventDefault();
        if (deadAt && !event.repeat) enterManual();
    } else if (KEY_DIRS[key]) {
        event.preventDefault();
        if (!deadAt && !event.repeat) queueTurn(KEY_DIRS[key]);
    }
}
```

- 按著 Ctrl、Alt 或 Meta 的組合鍵不處理，瀏覽器快速鍵照常運作。
- 輸入法選字中（`isComposing`）不處理。
- 焦點在搜尋框、按鈕等元素上時不處理，在搜尋框裡打空白不會誤觸遊戲。
- 自動模式只攔空白鍵；進入手動模式後，方向鍵、WASD、空白鍵和 ESC 才歸遊戲使用。

代價是空白鍵不能再用來往下捲頁。習慣用空白鍵閱讀的話，可以把觸發鍵換成其他按鍵。

### 轉向佇列，以及按住方向鍵的問題

蛇每 100 毫秒才走一格，玩家卻可能在一格之內連按兩個鍵，例如迴轉時的「上、左」。所以轉向要先排進佇列，每走一步取出一個，最多預存兩個。

第一版在這裡有個問題：按住方向鍵時，瀏覽器會持續送出 `keydown`，佇列被同一個方向塞滿，接下來真正要轉彎的那一下反而被丟掉。修正方式是忽略 `event.repeat`，而且跟目前方向同一條軸線（相同或相反）的按鍵不進佇列：

```js
function queueTurn(turn) {
    const last = turnQueue.length ? turnQueue[turnQueue.length - 1] : heading;
    const sameAxis = turn[0] === last[0] || turn[1] === last[1];
    if (!sameAxis && turnQueue.length < 2) turnQueue.push(turn);
}
```

### 分數與最高分

```js
function recordBest() {
    best = Math.max(best, readBest()); // 其他分頁可能已經刷新紀錄,先同步再比
    if (score > best) {
        best = score;
        saveBest();
    }
}
```

- 每次得分就寫入 `localStorage`，不等到遊戲結束。這樣按 ESC 離開，或視窗縮放導致重來時，紀錄都不會遺失。
- 比較之前先重新讀取一次，另一個分頁刷新的紀錄不會被舊的數字蓋掉。
- 讀寫都包在 `try…catch` 裡。瀏覽器停用儲存空間時，遊戲照常運作，只是不保存紀錄。

進入手動模式時，腳本會在 `<html>` 加上 `snake-playing` 這個 class，外觀的變化全部交給 CSS：

```scss
:root {
    --snake-opacity: 0.4;

    &.snake-playing {
        --snake-opacity: 0.95;
        --snake-card-background: rgba(255, 255, 255, 0.5);
    }
}
```

分數列是一個 `role="status"` 的 `<div>`，固定在畫面下方；寬度設為 `max-content` 並限制 `max-width`，在手機寬度下會換行，不會被螢幕邊緣切掉。

## 九、想調整或關閉

| 想改的東西 | 位置 | 目前的值 |
|---|---|---|
| 格子大小（蛇與蘋果跟著變） | `snake-bg.js` 的 `CELL` | 20 像素 |
| 移動速度 | `STEP_MS` | 100 毫秒走一格 |
| 蘋果數量 | `FOOD_COUNT` | 3 |
| 自動模式的長度上限 | `MAX_LENGTH` | 60 節 |
| 蛇與蘋果的顏色 | `custom.scss` 的 `--snake-body`、`--snake-food` | 綠色、紅色 |
| 背景的明顯程度 | `--snake-opacity` | 淺色 0.4、深色 0.45 |
| 卡片的透明程度 | `--snake-card-background` | 淺色 0.72、深色 0.75 |

要關閉的話，把 `layouts/_partials/footer/custom.html` 的內容清空，腳本就不會載入。如果也不想保留半透明卡片，再移除 `custom.scss` 裡覆寫 `--card-background` 的那一段。

## 十、驗證方式與部署時遇到的問題

| 項目 | 方式 | 結果 |
|---|---|---|
| 自動模式長時間執行 | 以假時鐘快轉，3 次各 20 分鐘 | 沒有撞死，蛇身沒有重疊 |
| 手動模式 | 實際按空白鍵、方向鍵、WASD、ESC，以及在搜尋框裡按空白鍵 | 轉向、計分、結束、離開都正常，搜尋框內不會誤觸 |
| 外觀 | 深色、淺色、手機寬度與文章頁 | 版面正常，沒有橫向捲軸 |
| 正式建置 | 本機執行 `hugo --minify` | 通過，頁面含有加上雜湊的 script 標籤 |

### 本機通過，GitHub Actions 卻建置失敗

第一次推上 GitHub 之後，Actions 在 **Build the site** 步驟失敗，網站停留在舊版。原因和貪吃蛇無關，是 Hugo 的版本差異：

- 部署流程 `.github/workflows/deploy.yml` 設定 `hugo-version: 'latest'`，當時的最新版是 v0.173.1。
- 本機安裝的是 v0.167.0。
- 設定檔裡的 `languageCode` 在 v0.158.0 被棄用，改名為 `locale`。

Hugo 對棄用項目的處理會隨版本升級：一開始只是警告，棄用滿 15 個小版本之後變成錯誤，建置直接失敗。v0.167 距離 v0.158 只有 9 個版本，所以本機只出現一行警告，很容易忽略：

```text
WARN  deprecated: project config key languageCode was deprecated in Hugo v0.158.0 and will be removed in a future release. Use locale instead.
```

到了 v0.173 剛好滿 15 個版本。修正只需要改一行：

```toml
# config/_default/config.toml
locale = "zh-tw" # 原本是 languageCode = "zh-tw"
```

改完再推一次，建置與部署都通過，頁面的 `<html lang>` 與 RSS 的語言標記仍然是 `zh-tw`。失敗的原因是我對照 Hugo 的棄用規則推斷出來的；兩次建置之間只改了這一行，結果由失敗變成通過。

這次得到兩個做法：

- 本機建置只要出現 `WARN deprecated`，就當成之後會讓部署失敗的問題先處理掉。
- 或者把部署流程的 Hugo 版本固定下來，和本機一致，要升級時再一起調整。

## 十一、常見問題

**蛇沒有出現**

檢視頁面原始碼，搜尋 `snake-bg`。找不到 script 標籤時，先確認 partial 的路徑與檔名，以及 `assets/js/snake-bg.js` 是否存在。標籤存在但檔案 404 時，檢查網址是不是用 `.RelPermalink` 產生的。

**按空白鍵沒有反應**

焦點可能停在搜尋框或按鈕上，先點一下頁面的空白處再按。

**蛇不會動**

系統開啟了「減少動態效果」時，自動模式只會顯示一張靜止畫面。這是刻意的設計，按空白鍵仍然可以遊玩。

**蛇太搶眼，或淡到看不見**

調整 `--snake-opacity`。蛇在卡片後面看不清楚時，把 `--snake-card-background` 的透明度數值調小。

完整的程式碼都在 [GitHub 儲存庫](https://github.com/hezhengmin/my-blog)，三個檔案複製到自己的 Stack 專案就能使用。
