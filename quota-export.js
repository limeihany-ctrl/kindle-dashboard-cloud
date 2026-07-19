const fs = require('fs');
const path = require('path');

const root = process.env.CODEX_SESSIONS || path.join(process.env.USERPROFILE || '', '.codex', 'sessions');
let newest = null;

function visit(dir) {
  let entries = [];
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

function formatReset(epochSeconds) {
  if (!epochSeconds) return '';
  const date = new Date(epochSeconds * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

visit(root);
if (!newest) throw new Error('No Codex session was found');
const stat = fs.statSync(newest.path);
const bytes = Math.min(stat.size, 1024 * 1024);
const buffer = Buffer.alloc(bytes);
const fd = fs.openSync(newest.path, 'r');
try { fs.readSync(fd, buffer, 0, bytes, stat.size - bytes); } finally { fs.closeSync(fd); }

for (const line of buffer.toString('utf8').split(/\r?\n/).reverse()) {
  if (!line.includes('"type":"token_count"')) continue;
  try {
    const event = JSON.parse(line);
    const primary = event.payload && event.payload.rate_limits && event.payload.rate_limits.primary;
    if (!primary || typeof primary.used_percent !== 'number') continue;
    process.stdout.write(JSON.stringify({
      percent: Math.max(0, Math.min(100, Math.round(100 - primary.used_percent))),
      reset: formatReset(primary.resets_at)
    }));
    process.exit(0);
  } catch (_) {}
}
throw new Error('No recent Codex token_count event was found');
