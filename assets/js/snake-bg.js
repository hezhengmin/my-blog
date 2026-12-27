/*
 * 貪吃蛇背景:平常是一條會自己找蘋果吃的蛇,畫在固定於頁面後方的 canvas 上。
 * 按空白鍵可以接手自己玩(方向鍵或 WASD 轉向、ESC 離開),吃到蘋果會計分。
 * 顏色與透明度由 assets/scss/custom.scss 的 --snake-* 變數控制。
 */
(() => {
    'use strict';

    const CELL = 20;            // 格子邊長(CSS 像素),蛇和蘋果的大小跟著它變
    const STEP_MS = 100;        // 蛇每走一格的間隔
    const FRAME_MS = 1000 / 30; // 畫面更新上限 30fps,省電
    const START_LENGTH = 5;
    const MAX_LENGTH = 60;      // 自動模式長到這麼長就不再變長,免得背景太搶眼
    const FOOD_COUNT = 3;
    const FADE_MS = 600;        // 撞死後淡出的時間
    const GAME_OVER_MS = 6000;  // 手動模式結束後放著不管,多久回到自動模式
    const BEST_KEY = 'snake-bg-best';
    const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const KEY_DIRS = {
        ArrowRight: DIRS[0], d: DIRS[0],
        ArrowDown: DIRS[1], s: DIRS[1],
        ArrowLeft: DIRS[2], a: DIRS[2],
        ArrowUp: DIRS[3], w: DIRS[3],
    };

    // 蘋果的點陣圖:R 果肉、H 反光、D 陰影、S 梗、L 葉子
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
    const APPLE_STEM = '#8a5a2b';
    const APPLE_LEAF = '#5fb760';

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.className = 'snake-bg';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);

    // 手動模式的分數列
    const hud = document.createElement('div');
    hud.className = 'snake-hud';
    hud.setAttribute('role', 'status');
    hud.hidden = true;
    document.body.append(hud);

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    // 以下座標一律用裝置像素,高 DPI 或系統縮放 125% 時方塊邊緣才不會糊
    let cell = CELL;
    let cols = 0;
    let rows = 0;
    let playable = false;

    let occupied = new Uint8Array(0); // 被蛇身佔住的格子
    let snake = [];                   // 格子編號 (y * cols + x),尾巴在前、頭在最後
    let foods = [];                   // { index, phase }
    let path = [];                    // 自動模式:接下來要走的格子
    let heading = DIRS[0];
    let deadAt = 0;

    let manual = false;               // 是否由玩家操作
    let turnQueue = [];               // 手動模式:還沒執行的轉向
    let score = 0;
    let best = readBest();

    let colors = {};
    let gridLayer = null;
    let glowBody = null;
    let glowFood = null;
    let appleLayer = null;

    let rafId = 0;
    let lastFrame = 0;
    let stepDebt = 0;
    let lastDpr = 0;

    /* ---------- 外觀 ---------- */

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

    // 光暈預先畫成一張小圖,每幀只要貼圖不必重算漸層
    function makeGlow(color) {
        const size = 64;
        const layer = document.createElement('canvas');
        layer.width = layer.height = size;
        const g = layer.getContext('2d');
        const fade = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        fade.addColorStop(0, 'rgba(0, 0, 0, 1)');
        fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
        g.fillStyle = fade;
        g.fillRect(0, 0, size, size);
        g.globalCompositeOperation = 'source-in';
        g.fillStyle = color;
        g.fillRect(0, 0, size, size);
        return layer;
    }

    // 把點陣圖放大成剛好一格大的蘋果貼圖。每個點的邊界都取整數像素,
    // 所以格子不是 10 的倍數時(系統縮放 125%、瀏覽器縮放 90%…)蘋果仍然佔滿一格且邊緣銳利
    function makeApple(color) {
        const edge = (i) => Math.round((i * cell) / APPLE.length);
        const layer = document.createElement('canvas');
        layer.width = layer.height = cell;
        const g = layer.getContext('2d');
        APPLE.forEach((row, y) => {
            [...row].forEach((pixel, x) => {
                if (pixel === '.') return;
                const box = [edge(x), edge(y), edge(x + 1) - edge(x), edge(y + 1) - edge(y)];
                g.fillStyle = pixel === 'S' ? APPLE_STEM : pixel === 'L' ? APPLE_LEAF : color;
                g.fillRect(...box);
                if (pixel === 'H' || pixel === 'D') {
                    g.fillStyle = pixel === 'H' ? 'rgba(255, 255, 255, 0.55)' : 'rgba(0, 0, 0, 0.22)';
                    g.fillRect(...box);
                }
            });
        });
        return layer;
    }

    // 格線和貼圖不會變,畫在離屏 canvas 上重複使用
    function buildLayers() {
        gridLayer = document.createElement('canvas');
        gridLayer.width = canvas.width;
        gridLayer.height = canvas.height;
        const g = gridLayer.getContext('2d');
        const line = Math.max(1, Math.round(cell / CELL));
        g.fillStyle = colors.grid;
        for (let x = 0; x <= canvas.width; x += cell) g.fillRect(x, 0, line, canvas.height);
        for (let y = 0; y <= canvas.height; y += cell) g.fillRect(0, y, canvas.width, line);

        glowBody = makeGlow(colors.body);
        glowFood = makeGlow(colors.food);
        appleLayer = makeApple(colors.food);
    }

    /* ---------- 分數 ---------- */

    function readBest() {
        try {
            return Number(localStorage.getItem(BEST_KEY)) || 0;
        } catch {
            return 0;
        }
    }

    function saveBest() {
        try {
            localStorage.setItem(BEST_KEY, String(best));
        } catch {
            /* 無痕模式等情況存不了就算了 */
        }
    }

    function recordBest() {
        best = Math.max(best, readBest()); // 其他分頁可能已經刷新紀錄,先同步再比
        if (score > best) {
            best = score;
            saveBest();
        }
    }

    function updateHud() {
        hud.hidden = !manual;
        if (!manual) return;
        hud.textContent = deadAt
            ? `遊戲結束 · 分數 ${score} · 最高 ${best} · 空白鍵再玩 · ESC 離開`
            : `分數 ${score} · 最高 ${best} · 方向鍵移動 · ESC 離開`;
    }

    /* ---------- 遊戲邏輯 ---------- */

    function reset() {
        occupied = new Uint8Array(cols * rows);
        snake = [];
        foods = [];
        path = [];
        turnQueue = [];
        heading = DIRS[0];
        deadAt = 0;
        stepDebt = 0;
        score = 0;

        playable = cols >= START_LENGTH + 4 && rows >= 5;
        if (playable) {
            const y = rows >> 1;
            const tailX = (cols >> 1) - START_LENGTH + 1;
            for (let i = 0; i < START_LENGTH; i++) {
                const index = y * cols + tailX + i;
                snake.push(index);
                occupied[index] = 1;
            }
            while (foods.length < FOOD_COUNT && spawnFood()) { /* 補滿蘋果 */ }
        }
        updateHud();
    }

    function spawnFood() {
        for (let tries = 0; tries < 200; tries++) {
            // 避開最外圈,蘋果的光暈才不會被畫面邊緣切掉
            const x = 1 + Math.floor(Math.random() * (cols - 2));
            const y = 1 + Math.floor(Math.random() * (rows - 2));
            const index = y * cols + x;
            if (occupied[index] || foods.some((food) => food.index === index)) continue;
            foods.push({ index, phase: Math.random() * Math.PI * 2 });
            return true;
        }
        return false;
    }

    // 往某個方向的下一格;超出邊界回傳 -1
    function cellToward(index, [dx, dy]) {
        const x = (index % cols) + dx;
        const y = Math.floor(index / cols) + dy;
        return x < 0 || y < 0 || x >= cols || y >= rows ? -1 : y * cols + x;
    }

    function freeNeighbors(index, offset = 0) {
        const result = [];
        for (let i = 0; i < 4; i++) {
            const next = cellToward(index, DIRS[(i + offset) % 4]);
            if (next >= 0 && !occupied[next]) result.push(next);
        }
        return result;
    }

    // 廣度優先搜尋:找出到「最近一顆蘋果」的最短路徑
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

    // 從某格出發還能走到多少格(數到 limit 就停)
    function roomFrom(start, limit) {
        const seen = new Set([start]);
        const stack = [start];
        while (stack.length && seen.size < limit) {
            for (const next of freeNeighbors(stack.pop())) {
                if (seen.has(next)) continue;
                seen.add(next);
                stack.push(next);
            }
        }
        return seen.size;
    }

    // 找不到通往蘋果的路時,往空間最大的方向走,盡量拖延不要撞死
    function wander() {
        const limit = snake.length + 50;
        let choice = -1;
        let mostRoom = 0;
        for (const next of freeNeighbors(snake[snake.length - 1])) {
            const room = roomFrom(next, limit);
            if (room > mostRoom) {
                choice = next;
                mostRoom = room;
            }
        }
        return choice < 0 ? null : [choice];
    }

    // 決定下一步要走到哪一格;無路可走回傳 -1
    function nextCell() {
        const head = snake[snake.length - 1];
        if (manual) {
            while (turnQueue.length) {
                const [dx, dy] = turnQueue.shift();
                if (dx === -heading[0] && dy === -heading[1]) continue; // 不能直接掉頭
                heading = [dx, dy];
                break;
            }
            return cellToward(head, heading);
        }

        if (!path.length) path = findPath() || wander() || [];
        if (!path.length) return -1;
        const next = path.shift();
        const dx = (next % cols) - (head % cols);
        heading = [dx, dx ? 0 : Math.sign(next - head)];
        return next;
    }

    function step(now) {
        const next = nextCell();
        const eaten = foods.findIndex((food) => food.index === next);
        const grows = eaten >= 0 && (manual || snake.length < MAX_LENGTH);

        // 尾巴這一步會讓出來的那格可以走,其他被蛇身佔住的格子不行
        const hitsBody = next >= 0 && occupied[next] && (grows || next !== snake[0]);
        if (next < 0 || hitsBody) {
            deadAt = now;
            updateHud();
            return;
        }

        if (!grows) occupied[snake.shift()] = 0; // 沒變長就縮尾巴
        snake.push(next);
        occupied[next] = 1;

        if (eaten >= 0) {
            foods.splice(eaten, 1);
            spawnFood();
            path = [];
            if (manual) {
                score++;
                recordBest(); // 每次得分就存,按 ESC 離開或視窗縮放時紀錄才不會丟
                updateHud();
            }
        }
    }

    /* ---------- 手動模式 ---------- */

    function enterManual() {
        manual = true;
        best = Math.max(best, readBest());
        document.documentElement.classList.add('snake-playing');
        reset();
        start();
    }

    function exitManual() {
        manual = false;
        document.documentElement.classList.remove('snake-playing');
        reset();
        if (reduceMotion.matches) {
            stop();
            render();
        }
    }

    // 正在打字或操作按鈕時,按鍵不該被遊戲攔走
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

    // 最多預存兩次轉向。跟目前方向相同或相反的按鍵不佔位置,
    // 否則按住方向鍵時佇列會被塞滿,下一次真正的轉向反而被擠掉
    function queueTurn(turn) {
        const last = turnQueue.length ? turnQueue[turnQueue.length - 1] : heading;
        const sameAxis = turn[0] === last[0] || turn[1] === last[1];
        if (!sameAxis && turnQueue.length < 2) turnQueue.push(turn);
    }

    /* ---------- 繪製 ---------- */

    function draw(now) {
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (gridLayer) ctx.drawImage(gridLayer, 0, 0);
        if (!playable) return;

        const half = cell / 2;
        const gap = Math.max(1, Math.round(cell / 16)); // 蛇身每節之間留的縫

        // 蘋果:底下墊一圈呼吸的紅色光暈
        for (const food of foods) {
            const x = (food.index % cols) * cell;
            const y = Math.floor(food.index / cols) * cell;
            const pulse = 0.5 + 0.5 * Math.sin(now / 500 + food.phase);

            const radius = cell * (1 + 0.5 * pulse);
            ctx.globalAlpha = 0.3 + 0.25 * pulse;
            ctx.drawImage(glowFood, x + half - radius, y + half - radius, radius * 2, radius * 2);
            ctx.globalAlpha = 1;
            ctx.drawImage(appleLayer, x, y);
        }

        // 蛇身:越靠近尾巴越透明。自動模式撞死會整條淡出,手動模式只變暗、留在原地
        let fade = 1;
        if (deadAt) {
            const gone = 1 - (now - deadAt) / FADE_MS;
            fade = manual ? Math.max(0.35, gone) : Math.max(0, gone);
        }
        const length = snake.length;
        ctx.fillStyle = colors.body;
        for (let i = 0; i < length; i++) {
            const x = (snake[i] % cols) * cell;
            const y = Math.floor(snake[i] / cols) * cell;
            ctx.globalAlpha = (0.3 + 0.7 * (i / (length - 1))) * fade;
            ctx.fillRect(x + gap, y + gap, cell - gap * 2, cell - gap * 2);
        }

        // 蛇頭:光暈加上一對朝前進方向的眼睛
        const head = snake[length - 1];
        const cx = (head % cols) * cell + half;
        const cy = Math.floor(head / cols) * cell + half;
        const glow = cell * 1.5;
        ctx.globalAlpha = 0.5 * fade;
        ctx.drawImage(glowBody, cx - glow, cy - glow, glow * 2, glow * 2);

        const eye = Math.max(1, Math.round(cell / 5));
        const reach = cell * 0.2;
        const [hx, hy] = heading;
        ctx.globalAlpha = fade;
        ctx.fillStyle = colors.eye;
        for (const side of [-1, 1]) {
            const ex = cx + hx * reach - hy * reach * side;
            const ey = cy + hy * reach + hx * reach * side;
            ctx.fillRect(Math.round(ex - eye / 2), Math.round(ey - eye / 2), eye, eye);
        }
        ctx.globalAlpha = 1;
    }

    // 使用者要求減少動態效果時,只畫一張靜止的畫面
    function render() {
        draw(reduceMotion.matches && !manual ? 0 : performance.now());
    }

    function resize() {
        const dpr = window.devicePixelRatio || 1;
        const width = Math.round(canvas.clientWidth * dpr);
        const height = Math.round(canvas.clientHeight * dpr);
        if (!width || !height) return;
        if (width === canvas.width && height === canvas.height && dpr === lastDpr && gridLayer) return;

        lastDpr = dpr;
        canvas.width = width;
        canvas.height = height;
        cell = Math.max(4, Math.round(CELL * dpr));

        const nextCols = Math.floor(width / cell);
        const nextRows = Math.floor(height / cell);
        if (nextCols !== cols || nextRows !== rows) {
            cols = nextCols;
            rows = nextRows;
            // 棋盤大小變了只能重來;正在手動玩的話直接交還給自動模式,
            // 免得沒人操作的蛇自己撞牆,或畫面太小時卡在手動模式出不來
            if (manual) exitManual();
            else reset();
        }
        buildLayers();
        render();
    }

    /* ---------- 主迴圈 ---------- */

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

    function start() {
        if (rafId || document.hidden) return;
        if (reduceMotion.matches && !manual) return;
        lastFrame = performance.now();
        rafId = requestAnimationFrame(frame);
    }

    function stop() {
        cancelAnimationFrame(rafId);
        rafId = 0;
    }

    readColors();
    resize();
    start();

    new ResizeObserver(resize).observe(canvas);
    document.addEventListener('keydown', onKeyDown);

    // 視窗拖到縮放比例不同的螢幕時,畫布的 CSS 尺寸不變、ResizeObserver 不會觸發,
    // 所以另外監聽像素比;每次變動後要用新的比例重新掛一次
    (function watchDpr() {
        const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
        query.addEventListener('change', () => {
            resize();
            watchDpr();
        }, { once: true });
    })();

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stop();
        else start();
    });

    reduceMotion.addEventListener('change', () => {
        if (reduceMotion.matches && !manual) {
            stop();
            render();
        } else {
            start();
        }
    });

    // 主題切換深色/淺色時,重新讀取顏色
    new MutationObserver(() => {
        readColors();
        buildLayers();
        render();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
})();
