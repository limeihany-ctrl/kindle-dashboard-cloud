const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 8090);
const TODO_FILE = process.env.TODO_FILE || path.join(__dirname, 'Dashboard Todo.md');
const QUOTA_FILE = process.env.QUOTA_FILE || path.join(__dirname, 'Codex Quota.md');
const CODEX_SESSIONS = process.env.CODEX_SESSIONS || path.join(process.env.USERPROFILE || '', '.codex', 'sessions');
let weatherCache = { at: 0, data: null };
let quotaCache = { at: 0, data: null };

function getJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'KindleDashboard/1.0' } }, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
      });
    }).on('error', reject);
  });
}

async function getWeather() {
  if (weatherCache.data && Date.now() - weatherCache.at < 20 * 60 * 1000) return weatherCache.data;
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=39.9042&longitude=116.4074&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=Asia%2FShanghai&forecast_days=1';
  let json;
  try { json = await getJson(url); }
  catch (_) { return weatherCache.data || { temp: '--', label: '暂不可用' }; }
  const labels = { 0: '晴', 1: '大部晴朗', 2: '多云', 3: '阴', 45: '雾', 48: '雾凇', 51: '小毛毛雨', 53: '毛毛雨', 55: '强毛毛雨', 61: '小雨', 63: '中雨', 65: '大雨', 71: '小雪', 73: '中雪', 75: '大雪', 80: '阵雨', 81: '阵雨', 82: '强阵雨', 95: '雷雨' };
  const result = {
    temp: Math.round(json.current.temperature_2m),
    feels: Math.round(json.current.apparent_temperature),
    humidity: json.current.relative_humidity_2m,
    wind: Math.round(json.current.wind_speed_10m),
    high: Math.round(json.daily.temperature_2m_max[0]),
    low: Math.round(json.daily.temperature_2m_min[0]),
    label: labels[json.current.weather_code] || '天气变化',
    sunrise: json.daily.sunrise[0].slice(11),
    sunset: json.daily.sunset[0].slice(11)
  };
  weatherCache = { at: Date.now(), data: result };
  return result;
}

function getTodos() {
  try {
    return fs.readFileSync(TODO_FILE, 'utf8').split(/\r?\n/)
      .map((line) => line.match(/^\s*-\s*\[ \]\s+(.+)$/))
      .filter(Boolean).map((match) => match[1]).slice(0, 6);
  } catch (_) { return []; }
}

function getManualQuota() {
  try {
    const text = fs.readFileSync(QUOTA_FILE, 'utf8');
    const percent = text.match(/(?:remaining|剩余)\s*[:：]\s*(\d{1,3})%?/i);
    const reset = text.match(/(?:reset|重置)\s*[:：]\s*(.+)/i);
    return {
      percent: Math.max(0, Math.min(100, Number(percent ? percent[1] : 0))),
      reset: reset ? reset[1].trim() : ''
    };
  } catch (_) { return { percent: 0, reset: '' }; }
}

function newestSessionFile(root) {
  let newest = null;
  function visit(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(fullPath);
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        const mtime = fs.statSync(fullPath).mtimeMs;
        if (!newest || mtime > newest.mtime) newest = { path: fullPath, mtime };
      }
    }
  }
  visit(root);
  return newest && newest.path;
}

function latestTokenCount(filePath) {
  const stat = fs.statSync(filePath);
  const bytes = Math.min(stat.size, 512 * 1024);
  const buffer = Buffer.alloc(bytes);
  const fd = fs.openSync(filePath, 'r');
  try { fs.readSync(fd, buffer, 0, bytes, stat.size - bytes); } finally { fs.closeSync(fd); }
  const lines = buffer.toString('utf8').split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (!lines[index].includes('"type":"token_count"')) continue;
    try {
      const event = JSON.parse(lines[index]);
      if (event.type === 'event_msg' && event.payload && event.payload.type === 'token_count') return event.payload;
    } catch (_) { /* Ignore a partial line while Codex is still writing. */ }
  }
  return null;
}

function formatReset(epochSeconds) {
  if (!epochSeconds) return '';
  const date = new Date(epochSeconds * 1000);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

function getQuota() {
  if (quotaCache.data && Date.now() - quotaCache.at < 15000) return quotaCache.data;
  try {
    const payload = latestTokenCount(newestSessionFile(CODEX_SESSIONS));
    const primary = payload && payload.rate_limits && payload.rate_limits.primary;
    if (!primary || typeof primary.used_percent !== 'number') throw new Error('No Codex rate limit event');
    const data = {
      percent: Math.max(0, Math.min(100, Math.round(100 - primary.used_percent))),
      reset: formatReset(primary.resets_at),
      used: primary.used_percent,
      windowMinutes: primary.window_minutes
    };
    quotaCache = { at: Date.now(), data };
    return data;
  } catch (_) {
    const data = getManualQuota();
    quotaCache = { at: Date.now(), data };
    return data;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function wordOfDay(now) {
  const book = JSON.parse(fs.readFileSync(path.join(__dirname, 'vocabulary.json'), 'utf8'));
  const words = Array.isArray(book) ? book : book.words;
  const halfHourSlot = Math.floor(now.getTime() / (30 * 60 * 1000));
  if (Array.isArray(book) && words.length && words[0].mode) {
    return words[halfHourSlot % words.length];
  }
  const originSlot = Math.floor(new Date(2026, 6, 19, 0, 0, 0).getTime() / (30 * 60 * 1000));
  const elapsed = Math.max(0, halfHourSlot - originSlot);
  const newIndex = Math.floor(elapsed / 2) % words.length;
  const isReview = elapsed % 2 === 1 && newIndex > 0;
  const reviewOffsets = [1, 3, 7, 14, 30];
  const offset = reviewOffsets[Math.floor(elapsed / 2) % reviewOffsets.length];
  const index = isReview ? Math.max(0, newIndex - offset) : newIndex;
  return {
    ...words[index],
    mode: isReview ? '复习' : '新词',
    progress: `${newIndex + 1}/${words.length}`,
    chapterProgress: `${Math.floor(newIndex / 20) + 1}/${Math.ceil(words.length / 20)}`,
    bookTitle: book.meta ? book.meta.title : '四六级核心词书'
  };
}

function render(weather, todos, quota, now) {
  const word = wordOfDay(now);
  const weekdays = ['星期日','星期一','星期二','星期三','星期四','星期五','星期六'];
  const date = `${now.getFullYear()}年${now.getMonth()+1}月${now.getDate()}日`;
  const todoRows = todos.length ? todos.map((todo) => `<li><span class="box"></span>${escapeHtml(todo)}</li>`).join('') : '<li class="empty">在 Dashboard Todo.md 中添加待办</li>';
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="1800"><meta name="viewport" content="width=device-width,initial-scale=1"><title>今日看板</title><style>
*{box-sizing:border-box}html{margin:0;width:100%;height:calc(100% + 2px);background:#fff}body{margin:0;width:100%;min-height:100%;background:#fff;color:#000;overflow-x:hidden;font-family:"Noto Sans CJK SC","Microsoft YaHei",sans-serif;padding:34px 38px 30px}.top{border-bottom:3px solid #000;padding-bottom:18px}.eyebrow{font-size:16px;letter-spacing:2px}.today{font-size:29px;font-weight:700;margin-top:4px}.glance{display:table;width:100%;border-bottom:1px solid #000}.weather,.quota{display:table-cell;width:50%;vertical-align:middle;padding:24px 0 20px}.weather{border-right:1px solid #000}.quota{padding-left:28px}.label{font-size:14px;font-weight:700;letter-spacing:3px;margin-bottom:7px}.degree{font:700 72px Georgia,serif;letter-spacing:-5px}.degree small{font:400 25px sans-serif;vertical-align:top}.condition{font-size:22px;font-weight:700;margin-left:15px}.quota-value{font:700 66px Georgia,serif;letter-spacing:-4px}.quota-value small{font:400 24px sans-serif}.quota-reset{font-size:14px;margin-top:5px}.meter{height:10px;border:1px solid #000;margin-top:10px;width:90%}.meter span{display:block;height:100%;background:#000}.section{padding:18px 0;border-bottom:1px solid #000}.section-title{font-size:15px;font-weight:700;letter-spacing:3px;margin-bottom:11px}.todo{margin:0;padding:0;list-style:none}.todo li{font-size:21px;line-height:1.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.box{display:inline-block;width:17px;height:17px;border:2px solid #000;margin-right:13px;vertical-align:-1px}.empty{color:#555}.word-section{position:relative;padding:19px 0 12px 49px;min-height:190px}.bookmark{position:absolute;left:0;top:20px;width:31px;border:2px solid #000;font-size:14px;font-weight:700;line-height:1.15;text-align:center;padding:8px 5px;word-break:break-all}.word{font:700 38px Georgia,serif;margin-right:9px}.phonetic{font:16px Georgia,serif}.meaning{font-size:21px;font-weight:700;margin:7px 0 12px}.example{font:italic 19px/1.45 Georgia,serif;margin:0}.translation{font-size:16px;margin-top:8px}.footer{font-size:13px;display:table;width:100%;padding-top:12px}.footer span{display:table-cell}.footer span:last-child{text-align:right}@media(max-width:620px){body{padding:25px 28px 26px}.degree{font-size:61px}.quota-value{font-size:55px}.todo li{font-size:19px}}
</style></head><body><header class="top"><div class="eyebrow">BEIJING · ${weekdays[now.getDay()]}</div><div class="today">${date}</div></header><section class="glance"><div class="weather"><div class="label">北京天气</div><span class="degree">${weather.temp}<small>°C</small></span><span class="condition">${weather.label}</span></div><div class="quota"><div class="label">CODEX 剩余额度</div><div class="quota-value">${quota.percent}<small>%</small></div><div class="meter"><span style="width:${quota.percent}%"></span></div>${quota.reset ? `<div class="quota-reset">重置：${escapeHtml(quota.reset)}</div>` : ''}</div></section><section class="section"><div class="section-title">今日待办 · TODO</div><ul class="todo">${todoRows}</ul></section><section class="word-section"><div class="bookmark">${escapeHtml(word.mode)}<br>单词</div><div><span class="word">${escapeHtml(word.word)}</span><span class="phonetic">${escapeHtml(word.phonetic)}</span></div><div class="meaning">${escapeHtml(word.meaning)}</div><p class="example">${escapeHtml(word.example)}</p><div class="translation">${escapeHtml(word.translation)}</div></section><footer class="footer"><span>${escapeHtml(word.mode)} · 第 ${escapeHtml(word.progress)} 词 · 第 ${escapeHtml(word.chapterProgress)} 章</span><span>30 分钟刷新</span></footer><script>setTimeout(function(){window.scrollTo(0,1)},250);</script></body></html>`;
}

http.createServer(async (req, res) => {
  try {
    if (req.url === '/dashboard.png') {
      const imagePath = path.join(__dirname, 'dashboard.png');
      if (!fs.existsSync(imagePath)) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end('Dashboard image is not ready');
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': fs.statSync(imagePath).size, 'Cache-Control': 'no-store' });
      return fs.createReadStream(imagePath).pipe(res);
    }
    const now = new Date();
    const weather = await getWeather();
    if (req.url === '/api/dashboard') {
      const payload = {
        generatedAt: now.toISOString(),
        weather,
        quota: getQuota(),
        todos: getTodos(),
        word: wordOfDay(now)
      };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(payload));
    }
    const body = render(weather, getTodos(), getQuota(), now);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Dashboard 暂时无法更新：' + error.message);
  }
}).listen(PORT, '0.0.0.0', () => console.log(`Kindle Dashboard: http://0.0.0.0:${PORT}`));
