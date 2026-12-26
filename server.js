// Сервер игры «Прорыв»: отдаёт игру, хранит деревни, следит за правилами набегов, отвечает боту.
// Нужен только Node.js 18 или новее, дополнительные пакеты не требуются.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const NAME = require('./names.js');                 // правила названий и фильтр мата

const env = k => String(process.env[k] || '').trim().replace(/^["']|["']$/g, '');
const TOKEN = env('BOT_TOKEN');          // токен бота от @BotFather
const site = env('WEBAPP_URL') || env('RAILWAY_PUBLIC_DOMAIN');  // адрес, где открыта игра; на Railway определяется сам
const URL_ = site ? 'https://' + site.replace(/^https?:\/\//, '').replace(/\/+$/, '') : '';
const PORT = +process.env.PORT || 8080;
const DISK = env('DATA_DIR') || env('RAILWAY_VOLUME_MOUNT_PATH'), DIR = DISK || __dirname; // папка, где хранятся деревни
try { fs.mkdirSync(DIR, { recursive: true }); fs.accessSync(DIR, fs.constants.W_OK); } catch (e) { console.error('Нет доступа к папке', DIR, e.message); process.exit(1); }
const GUESTS = process.env.ALLOW_GUESTS === '1';    // пускать без Telegram, только для проверки
const BADW = (process.env.BAD_WORDS || '').split(',').map(x => x.trim()).filter(x => x.length > 2); // свои запрещённые слова через запятую
const FILE = path.join(DIR, 'data.json');
const CD = 3 * 60e3, ONLINE = 25e3, RAID_MAX = 15 * 60e3, RAID_SILENT = 45e3;

let botName = '';
let DB = { players: {}, clans: {}, raids: {}, secret: crypto.randomBytes(32).toString('hex') };
try { DB = Object.assign(DB, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { if (e.code !== 'ENOENT') { console.error('Не читается data.json:', e.message); process.exit(1); } }
let dirty = false, writing = false;
for (const c of Object.values(DB.clans)) c.rq = c.rq || {};
// Запись в файл: сначала во временный, потом замена, чтобы сбой не испортил деревни
const tmp = FILE + '.tmp';
function flush() {
  if (!dirty || writing) return; dirty = false; writing = true;
  const bad = e => { writing = false; dirty = true; console.error('Не сохраняется data.json:', e.message); };
  fs.writeFile(tmp, JSON.stringify(DB), e => { if (e) return bad(e); fs.rename(tmp, FILE, e2 => { if (e2) return bad(e2); writing = false; }); });
}
function flushNow() { try { const t2 = FILE + '.tmp2'; fs.writeFileSync(t2, JSON.stringify(DB)); fs.renameSync(t2, FILE); } catch (e) { console.error('Не сохраняется data.json:', e.message); } }
// Копия на каждый день недели: data-0.json … data-6.json
let copyDay = -1;
function backup() { const d = new Date().getDay(); if (d === copyDay || !fs.existsSync(FILE)) return; copyDay = d; fs.copyFile(FILE, path.join(DIR, `data-${d}.json`), e => e && console.error('Копия не сохранилась:', e.message)); }
backup(); setInterval(() => { flush(); backup(); }, 5000);
for (const x of ['SIGINT', 'SIGTERM']) process.on(x, () => { flushNow(); process.exit(0); });

const sess = new Map();   // sid -> набег, который идёт сейчас
const seen = new Map();   // id -> когда игрок в последний раз отвечал в свободной игре
const now = () => Date.now();
const online = id => now() - (seen.get(id) || 0) < ONLINE;
const num = (v, a, b, d = a) => Number.isFinite(+v) ? Math.min(b, Math.max(a, Math.floor(+v))) : d;
const word = (s, n) => String(s || '').replace(/[<>&"'`\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, n);
const LANDS = ['north', 'steppe', 'desert', 'mount', 'forest', 'lagoon'];
const RES = ['wood', 'stone', 'food', 'iron', 'silver'];
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d);
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Проверка подписи Telegram: https://core.telegram.org/bots/webapps
function tgUser(init) {
  if (!TOKEN || !init) return null;
  const p = new URLSearchParams(init), h = p.get('hash'); if (!h) return null; p.delete('hash');
  const str = [...p].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  if (!same(hmac(hmac('WebAppData', TOKEN).digest(), str).digest('hex'), h)) return null;
  if (now() / 1000 - +p.get('auth_date') > 86400) return null;
  try { return JSON.parse(p.get('user')); } catch { return null; }
}
const mkTok = id => { const b = id + '.' + (now() + 7 * 864e5); return b + '.' + hmac(DB.secret, b).digest('hex'); };
const readTok = t => { const m = /^(.+)\.(\d+)\.([0-9a-f]{64})$/.exec(String(t || '')); return m && +m[2] > now() && same(hmac(DB.secret, m[1] + '.' + m[2]).digest('hex'), m[3]) ? m[1] : null; };
const P = id => DB.players[id] || (DB.players[id] = { save: {}, v: null, cd: 0, hit: 0, clan: '' });
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k) ? o[k] : null;
const last = new Map();   // id -> ключ последнего входа: игра открыта только на одном устройстве
const sent = new Map();   // id -> что игрок уже получил, чтобы присылать только изменения
const VS = new Map();     // id -> готовая строка с деревней
const vstr = (id, p) => { let v = VS.get(id); if (!v) { const { t, ...x } = p.v; VS.set(id, v = JSON.stringify({ ...x, clan: p.clan || '', don: p.clan ? x.don : 0 })); } return v; };

// Названия деревень: у двух игроков не бывает одинаковых
const NM = new Map(); for (const k in DB.players) for (const n of Object.values(DB.players[k].nm || {})) NM.set(NAME.key(n), k);

// Кланы: кто в каком клане, решает только сервер
const CLAN_MAX = 30;
const members = c => Object.entries(DB.players).filter(([, p]) => p.clan === c);
let cs = null, csT = 0;
function clanStat() { if (cs && now() - csT < 1000) return cs; csT = now(); cs = {}; for (const k in DB.clans) { const c = DB.clans[k]; cs[k] = { n: c.n, by: c.by, o: c.o ? 1 : 0, m: 0, f: 0 }; } for (const k in DB.players) { const p = DB.players[k], c = p.clan && cs[p.clan]; if (c) { c.m++; c.f += p.v ? p.v.fame : 0; } } return cs; }
const touched = id => { VS.delete(id); cs = null; dirty = true; };
const unask = id => { for (const k in DB.clans) delete DB.clans[k].rq[id]; };
function joinClan(id, k) { const p = P(id); unask(id); p.clan = k; if (p.v) p.v.don = 0; touched(id); }
function leaveClan(id) {
  const p = P(id), k = p.clan, c = own(DB.clans, k); p.clan = ''; if (p.v) { p.v.don = 0; p.v.msg = null; } touched(id); if (!c) return;
  const m = members(k); if (!m.length) { delete DB.clans[k]; return; }
  if (c.by === id) c.by = m.sort((a, b) => (b[1].v ? b[1].v.don : 0) - (a[1].v ? a[1].v.don : 0))[0][0];
}
const sessTo = id => { for (const s of sess.values()) if (s.to === id) return s; };
const sessBy = id => { for (const s of sess.values()) if (s.by === id) return s; };
function close(s, rep) {
  sess.delete(s.sid); const t = P(s.to); t.cd = now() + CD; if (!online(s.to)) t.hit = 1;
  if (rep) { const id = crypto.randomBytes(8).toString('hex'); DB.raids[id] = { id, to: s.to, from: s.by, n: s.n, at: now(), ...rep }; }
  dirty = true;
}
setInterval(() => { for (const s of [...sess.values()]) if (now() - s.beat > RAID_SILENT || now() - s.at > RAID_MAX) close(s, null); for (const k in DB.raids) if (now() - DB.raids[k].at > 30 * 864e5) { delete DB.raids[k]; dirty = true; } }, 5000);

// Невозможные числа в сохранении обрезаем: запасы не больше амбаров, оружие не выше 5 уровня, слава не растёт рывком
const grow = (p, k, v) => { const g = p.g = p.g || {}, o = g[k] || { v: 0, t: now() - 6e5 }, m = Math.min(num(v, 0, 1e6), o.v + 200 + (now() - o.t) / 6e4 * 120); g[k] = { v: Math.floor(m), t: now() }; return Math.floor(m); };
function sane(p, o, slot) {
  if (p.nm && p.nm[slot]) o.name = p.nm[slot];
  o.hall = num(o.hall, 1, 4); o.wall = num(o.wall, 0, 4); o.p = o.p.slice(0, 12);
  const lv = k => o.p.reduce((a, x) => { if (!x || typeof x !== 'object') return a; x.l = num(x.l, 1, 3); return x.k === k ? a + x.l : a; }, 0);
  const cap = 150 + lv('store') * 200 + 1500; o.war = num(o.war, 0, lv('barracks') * 3);
  if (o.r && typeof o.r === 'object') for (const k in o.r) o.r[k] = Number.isFinite(+o.r[k]) ? Math.min(cap, Math.max(0, +o.r[k])) : 0;
  if (o.gear && typeof o.gear === 'object') for (const k in o.gear) o.gear[k] = num(o.gear[k], 0, k === 'arm' ? 3 : 5);
  if (o.u && typeof o.u === 'object') for (const k in o.u) o.u[k] = num(o.u[k], 0, 40);
  if (slot === 'free') { o.fame = grow(p, 'fame', o.fame); o.don = p.clan ? grow(p, 'don', o.don) : 0; }
  return o;
}

const A = {
  hello(_, b) {
    const u = tgUser(b.init); let id = u && u.id ? 'tg' + u.id : null;
    if (!id && GUESTS && /^g-[a-z0-9]{6,20}$/.test(b.guest || '')) id = b.guest;
    if (!id) return { why: 'Открой игру через бота в Telegram, чтобы играть с другими.' };
    const tok = mkTok(id) ; last.set(id, tok); sent.delete(id);
    return { tok, id, save: P(id).save, at: P(id).at || {}, nm: P(id).nm || {}, now: now(), bot: botName };
  },
  name(id, b) {
    if (!['free', 'story'].includes(b.slot)) return { why: 'Неизвестный режим' };
    const n = NAME.tidy(b.x), why = NAME.bad(n, BADW); if (why) return { why };
    const k = NAME.key(n), h = NM.get(k); if (h && h !== id) return { why: 'Такая деревня уже есть, придумай другое' };
    const p = P(id), nm = p.nm = p.nm || {}, old = nm[b.slot]; nm[b.slot] = n; NM.set(k, id);
    if (old && !Object.values(nm).some(x => NAME.key(x) === NAME.key(old))) NM.delete(NAME.key(old));
    if (b.slot === 'free' && p.v) p.v.n = n; touched(id); return { ok: 1 };
  },
  save(id, b) {
    if (!['free', 'story'].includes(b.slot) || typeof b.data !== 'string' || b.data.length > 200e3) return { why: 'Неверное сохранение' };
    let o; try { o = JSON.parse(b.data); } catch { return { why: 'Неверное сохранение' }; } if (!o || typeof o !== 'object' || !Array.isArray(o.p)) return { why: 'Неверное сохранение' };
    const p = P(id); p.save[b.slot] = JSON.stringify(sane(p, o, b.slot)); (p.at = p.at || {})[b.slot] = now(); dirty = true; return { ok: 1 };
  },
  pub(id, b) {
    if (!P(id).nm || !P(id).nm.free) return { why: 'Сначала назови деревню' };
    const v = b.v || {}, p = P(id), L = v.loot || {}, po = v.posts || {};
    p.v = { n: p.nm.free, seed: num(v.seed, 1, 99999), hall: num(v.hall, 1, 4), p: Array.from({ length: 12 }, (_, i) => { const x = Array.isArray(v.p) ? v.p[i] : null; return x && /^[a-z]{3,10}$/.test(x.k) ? { k: x.k, l: num(x.l, 1, 3) } : null; }), wall: num(v.wall, 0, 4), bio: LANDS.includes(v.bio) ? v.bio : '', tw: [0, 1, 2, 3].map(i => v.tw && v.tw[i] ? 1 : 0),
      posts: Object.fromEntries(['gate', 'yard', 'hall', 'west', 'east', 'back'].map(k => [k, num(po[k], 0, 3)])), lv: num(v.lv, 1, 5), fame: Math.min(num(v.fame, 0, 1e6), p.g && p.g.fame ? p.g.fame.v : 200), don: p.clan ? Math.min(num(v.don, 0, 1e6), p.g && p.g.don ? p.g.don.v : 200) : 0, msg: v.msg ? { k: num(v.msg.k, 0, 9), t: num(v.msg.t, 0, 9e15) } : null, loot: Object.fromEntries(RES.map(k => [k, num(L[k], 0, 600)])), t: now() };
    touched(id); return { ok: 1 };
  },
  sync(id, b) {
    const p = P(id);
    if (b.on) { if (!online(id) && p.hit) { p.hit = 0; p.cd = Math.max(p.cd, now() + CD); dirty = true; } seen.set(id, now()); }
    const my = b.sid && sess.get(b.sid); if (my && my.by === id) my.beat = now();
    const h = p.v ? p.v.hall : 1; let L = Object.entries(DB.players).filter(([k, x]) => k !== id && x.v);
    if (L.length > 80) { const w = ([k, x]) => (p.clan && x.clan === p.clan ? 1e6 : 0) + (online(k) ? 1e4 : 0) - Math.abs(x.v.hall - h) * 100 - Math.min(99, (now() - x.v.t) / 864e5); L = L.map(e => [w(e), e]).sort((a, c) => c[0] - a[0]).slice(0, 80).map(e => e[1]); }
    const m = new Map();
    for (const [k, x] of L) m.set('v:' + k, `{"v":${vstr(k, x)},"on":${online(k) ? 1 : 0},"busy":${sessTo(k) ? 1 : 0},"cd":${x.cd > now() ? x.cd : 0},"hit":${x.hit ? 1 : 0}}`);
    const st = clanStat(); for (const k in st) m.set('c:' + k, JSON.stringify(st[k]));
    // присылаем только то, что изменилось с прошлого ответа
    const old = sent.get(id), base = old && old.n === b.n ? old.m : null, n = (old ? old.n : 0) + 1, set = [], del = [];
    for (const [k, v] of m) if (!base || base.get(k) !== v) set.push(JSON.stringify(k) + ':' + v);
    if (base) for (const k of base.keys()) if (!m.has(k)) del.push(k);
    sent.set(id, { n, m });
    const inc = sessTo(id), c = own(DB.clans, p.clan);
    const rest = JSON.stringify({ now: now(), n, full: base ? 0 : 1, del, inc: inc ? { sid: inc.sid, n: inc.n } : null, raids: Object.values(DB.raids).filter(r => r.to === id).slice(0, 20), ev: my && my.by === id ? { al: my.al, help: my.help } : null,
      me: { c: p.clan || '', q: Object.keys(DB.clans).find(k => id in DB.clans[k].rq) || '', rq: c && c.by === id ? Object.keys(c.rq).filter(k => DB.players[k] && DB.players[k].v).slice(0, 30).map(k => { const v = DB.players[k].v; return { id: k, n: v.n, hall: v.hall, fame: v.fame }; }) : [] } });
    return rest.slice(0, -1) + ',"set":{' + set.join(',') + '}}';
  },
  begin(id, b) {
    const t = own(DB.players, b.to), me = P(id);
    if (!t || !t.v || b.to === id) return { why: 'Такой деревни нет.' };
    if (!me.v) return { why: 'Сначала возьми карту у Рыси.' };
    if (t.clan && t.clan === me.clan) return { why: 'Это деревня твоего клана.' };
    if (sessTo(b.to)) return { why: 'На эту деревню уже кто-то напал.' };
    const old = sessBy(id); if (old) close(old, null);
    if (t.cd > now()) return { why: 'Деревня отдыхает после набега. Подожди немного.' };
    if (!online(b.to) && t.hit) return { why: 'Её уже грабили, пока хозяина не было. Дождись, когда он вернётся.' };
    const s = { sid: crypto.randomBytes(9).toString('hex'), by: id, to: b.to, n: me.v.n, at: now(), beat: now(), al: 0, help: 0, loot: { ...t.v.loot } };
    sess.set(s.sid, s); return { ok: 1, sid: s.sid };
  },
  end(id, b) {
    const s = sess.get(b.sid); if (!s || s.by !== id) return { why: 'Набег уже закончен.' };
    // больше, чем лежало в деревне, унести нельзя, и слишком быстрый набег не засчитывается
    const fair = now() - s.at > 15e3, loot = {}; for (const k of RES) loot[k] = fair ? Math.min(num(b.loot && b.loot[k], 0, 600), s.loot[k] || 0) : 0;
    close(s, { loot, stars: fair ? num(b.stars, 0, 3) : 0, kills: num(b.kills, 0, 60) }); return { ok: 1 };
  },
  def(id, b) { const s = sess.get(b.sid); if (!s || s.to !== id) return {}; s.al = b.al ? 1 : 0; s.help = Math.max(s.help, num(b.help, 0, 4)); return { ok: 1 }; },
  ack(id, b) { const r = DB.raids[b.id]; if (r && r.to === id) { delete DB.raids[b.id]; dirty = true; } return { ok: 1 }; },
  clan(id, b) {
    const p = P(id), c = own(DB.clans, p.clan), lead = c && c.by === id, no = why => ({ why }), x = String(b.x || '');
    if (['new', 'join'].includes(b.op)) { if (!p.v) return no('Сначала возьми карту у Рыси.'); if (c) return no('Ты уже в клане.'); }
    switch (b.op) {
      case 'new': {
        const n = word(x, 18); if (n.length < 2) return no('Слишком короткое имя.'); if (NAME.rude(n, BADW)) return no('Такое слово нельзя, придумай другое.');
        if (Object.values(DB.clans).some(c => NAME.key(c.n) === NAME.key(n))) return no('Клан с таким именем уже есть.');
        const k = 'c' + crypto.randomBytes(5).toString('hex'); DB.clans[k] = { n, by: id, t: now(), o: b.o === 0 ? 0 : 1, rq: {} }; joinClan(id, k); return { ok: 1, id: k };
      }
      case 'join': {
        const t = own(DB.clans, x); if (!t) return no('Такого клана больше нет.'); if (members(x).length >= CLAN_MAX) return no(`В клане уже ${CLAN_MAX} деревень.`);
        if (t.o) { joinClan(id, x); return { ok: 1, id: x }; }
        if (Object.keys(t.rq).length >= 50) return no('У этого клана слишком много заявок. Попробуй позже.');
        unask(id); t.rq[id] = now(); dirty = true; return { ok: 1, wait: 1 };
      }
      case 'cancel': unask(id); dirty = true; return { ok: 1 };
      case 'leave': if (c) leaveClan(id); return { ok: 1 };
    }
    if (!lead) return no('Это может только глава клана.');
    switch (b.op) {
      case 'type': c.o = b.o ? 1 : 0; touched(id); return { ok: 1 };
      case 'no': delete c.rq[x]; dirty = true; return { ok: 1 };
      case 'yes': if (!(Object.hasOwn(c.rq, x))) return no('Заявку уже отозвали.'); if (members(p.clan).length >= CLAN_MAX) return no(`В клане уже ${CLAN_MAX} деревень.`); joinClan(x, p.clan); return { ok: 1 };
      case 'kick': if (x === id || !own(DB.players, x) || DB.players[x].clan !== p.clan) return no('Этого игрока нет в клане.'); leaveClan(x); return { ok: 1 };
    }
    return no('Неизвестное действие.');
  }
};
const rate = new Map(); setInterval(() => rate.clear(), 10000);
const many = (k, n) => { const c = (rate.get(k) || 0) + 1; rate.set(k, c); return c > n; };
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.js': 'text/javascript; charset=utf-8' };
const PAGE = [path.join(__dirname, 'public', 'index.html'), path.join(__dirname, 'index.html')].find(p => fs.existsSync(p)) || path.join(__dirname, 'index.html'); // игра лежит в public или рядом
const zip = q => /\bgzip\b/.test(q.headers['accept-encoding'] || '');
const files = new Map();  // игра лежит в памяти уже сжатой
let tgJs = null;          // скрипт Telegram отдаём сами: telegram.org открывается не у всех
if (TOKEN) fetch('https://telegram.org/js/telegram-web-app.js').then(r => r.ok ? r.text() : null).then(t => { if (t && t.includes('WebApp')) tgJs = Buffer.from(t); }).catch(() => {});
const server = http.createServer((q, r) => {
  const json = (c, o) => {
    const s = Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)), h = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
    if (s.length > 1200 && zip(q)) return zlib.gzip(s, { level: 5 }, (e, z) => { if (e) { r.writeHead(500); return r.end(); } h['content-encoding'] = 'gzip'; r.writeHead(c, h); r.end(z); });
    r.writeHead(c, h); r.end(s);
  };
  const u = q.url.split('?')[0];
  if (q.method === 'POST' && u.endsWith('/api')) {
    const ip = String(q.headers['x-forwarded-for'] || q.socket.remoteAddress).split(',').pop().trim(); if (many('ip' + ip, 2000)) return json(429, { why: 'Слишком часто' });
    let s = '', big = false; q.setEncoding('utf8'); q.on('data', d => { s += d; if (s.length > 260e3) { big = true; q.destroy(); } });
    q.on('end', () => {
      if (big) return; let b; try { b = JSON.parse(s); } catch { return json(400, {}); }
      const f = b && Object.hasOwn(A, b.a) && A[b.a]; if (!f) return json(404, {});
      const id = b.a === 'hello' ? null : readTok(b.tok); if (b.a !== 'hello' && !id) return json(401, {});
      if (id) { if (many(id, 150)) return json(429, { why: 'Слишком часто' }); const l = last.get(id); if (!l) last.set(id, b.tok); else if (l !== b.tok) return json(200, { kick: 1 }); }
      try { json(200, f(id, b)); } catch (e) { console.error(e); json(500, {}); }
    });
    return;
  }
  if (q.method !== 'GET' && q.method !== 'HEAD') { r.writeHead(405); return r.end(); }
  if (u === '/tg.js') { if (!tgJs) { r.writeHead(302, { location: 'https://telegram.org/js/telegram-web-app.js' }); return r.end(); } r.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'max-age=3600' }); return r.end(tgJs); }
  if (u === '/health') { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ online: [...seen.keys()].filter(online).length, players: Object.keys(DB.players).length, raids: sess.size, mb: Math.round(process.memoryUsage().rss / 1048576) })); }
  if (u !== '/' && u !== '/index.html') { r.writeHead(404); return r.end('Нет такой страницы'); }
  const f = 'index.html', full = PAGE;   // наружу отдаём только саму игру
  fs.stat(full, (e, st) => {
    if (e || !st.isFile()) { r.writeHead(404); return r.end('Нет такой страницы'); }
    let c = files.get(f); if (!c || c.t !== st.mtimeMs) { const d = fs.readFileSync(full); files.set(f, c = { t: st.mtimeMs, d, z: zlib.gzipSync(d, { level: 9 }), tag: '"' + crypto.createHash('sha1').update(d).digest('hex').slice(0, 20) + '"' }); }
    const h = { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', etag: c.tag, vary: 'accept-encoding' };
    if ((q.headers['if-none-match'] || '').includes(c.tag)) { r.writeHead(304, h); return r.end(); }
    if (zip(q)) h['content-encoding'] = 'gzip'; r.writeHead(200, h); r.end(q.method === 'HEAD' ? '' : zip(q) ? c.z : c.d);
  });
});
server.keepAliveTimeout = 65000;
server.listen(PORT, () => {
  console.log(`Прорыв запущен, порт ${PORT}.`);
  if (!fs.existsSync(PAGE)) console.log('ОШИБКА: нет файла index.html, загрузи его.');
  console.log(TOKEN ? 'Токен бота: есть.' : 'Токен бота: НЕТ. Добавь переменную BOT_TOKEN.');
  console.log(URL_ ? `Адрес игры: ${URL_}` : 'Адрес игры: НЕТ. Создай домен или добавь переменную WEBAPP_URL и перезапусти сервер.');
  console.log(DISK ? `Деревни хранятся в ${DIR}. Игроков: ${Object.keys(DB.players).length}.` : 'ВНИМАНИЕ: диск не подключён, при перезапуске деревни могут пропасть.');
});

// Бот: на /start присылает кнопку с игрой
const tg = (m, o) => fetch(`https://api.telegram.org/bot${TOKEN}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) }).then(r => r.json());
async function bot() {
  if (!TOKEN || !URL_) return console.log('Бот не запущен: нужны токен и адрес игры.');
  try { await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Играть', web_app: { url: URL_ + '/' } } }); await tg('setMyCommands', { commands: [{ command: 'start', description: 'Открыть игру' }] }); } catch (e) { console.error('Бот:', e.message); }
  for (let k = 0; k < 5 && !botName; k++) try { botName = (await tg('getMe', {})).result?.username || ''; } catch { await new Promise(z => setTimeout(z, 3000)); }
  console.log(botName ? `Бот работает: https://t.me/${botName}` : 'Бот не отвечает. Проверь токен.');
  let off = 0;
  for (;;) {
    try {
      const r = await tg('getUpdates', { offset: off, timeout: 50, allowed_updates: ['message'] });
      if (!r.ok) { console.error('Бот:', r.description); await new Promise(z => setTimeout(z, 5000)); continue; }
      for (const x of r.result) { off = x.update_id + 1; const m = x.message; if (!m || m.chat.type !== 'private' || !/^\/start/.test(m.text || '')) continue;
        const k = (/^\/start (c[0-9a-f]{10})$/.exec(m.text) || [])[1], c = own(DB.clans, k); // приглашение в клан
        await tg('sendMessage', { chat_id: m.chat.id, text: c ? `Тебя зовут в клан «${c.n}». Открой игру: приглашение ждёт в свободном режиме.` : 'Это «Прорыв». Отстрой деревню, пройди сюжет или устрой набег на соседей.', reply_markup: { inline_keyboard: [[{ text: 'Играть', web_app: { url: URL_ + '/' + (c ? '?clan=' + k : '') } }]] } }); }
    } catch (e) { await new Promise(z => setTimeout(z, 5000)); }
  }
}
bot();
