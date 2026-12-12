// Beach Draw - scraping and data rules (no AI, runs in GitHub Actions).
// Pure functions: every parser takes HTML/CSV text and a `parseHTML(html) -> Document` function,
// so the same code runs in Node (linkedom) and in a browser (DOMParser) for testing.

// Players come from config.json (setPlayers). These defaults keep old callers working.
export let PLAYERS = ['Helena Hnátová', 'Markéta Hnátová'];
// ABV categories a player no longer plays (hidden in the app, never used for her profile link)
// a player with "seniors": true in config.json: ČVS women's tournaments (Ženy, U21-U23) are searched as well
export let SENIORS = false;
export let ABV_EXCLUDE = { 'Helena Hnátová': ['ZKY'] };
export function setPlayers(list) {
  PLAYERS = list.map(p => nfc(p.name).trim());
  SENIORS = list.some(p => p.seniors === true);
  ABV_EXCLUDE = Object.fromEntries(list.filter(p => Array.isArray(p.abvExclude) && p.abvExclude.length).map(p => [nfc(p.name).trim(), p.abvExclude]));
}
export const surnames = () => [...new Set(PLAYERS.map(p => lastWord(p)))];
export const PVS = 'https://www.volejbalpraha.cz';
export const CVF = 'https://www.cvf.cz';

/* ---------------- small helpers ---------------- */
export const txt = el => (el && el.textContent ? el.textContent : '').replace(/\s+/g, ' ').trim();
const nfc = s => String(s || '').normalize('NFC');
const fold = s => nfc(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const lastWord = n => nfc(n).trim().split(/\s+/).pop();
export const keyOf = (p1, p2) => `${lastWord(p1)}/${lastWord(p2)}`;
export const isGirl = name => PLAYERS.some(p => fold(p) === fold(name));
export const girlName = name => PLAYERS.find(p => fold(p) === fold(name)) || null;
export const hasGirl = text => { const f = fold(text); return surnames().some(n => f.includes(fold(n))); };
const num = s => { if (s == null) return null; const t = String(s).replace(/\s/g, '').replace(',', '.'); if (t === '' || t === '-') return null; const v = Number(t); return Number.isFinite(v) ? v : null; };
const int = s => { const v = parseInt(String(s || '').trim(), 10); return Number.isFinite(v) ? v : null; };
const hhmm = s => { const m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? m[1].padStart(2, '0') + ':' + m[2] : null; };
export function pragueToday(d = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(d); }
export function addDays(s, n) { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function pragueIso(d = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'longOffset' }).formatToParts(d).map(p => [p.type, p.value]));
  const off = (parts.timeZoneName || 'GMT+01:00').replace('GMT', '') || '+00:00';
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}:${parts.second}${off}`;
}
export const statusFor = (date, today) => date < today ? 'finished' : date === today ? 'live' : 'upcoming';
// status from the days the girls' leagues actually play (PVS notice), else from the tournament date
export function tStatus(t, today) {
  const ds = (t.leagues || []).map(l => l.when && l.when.date).filter(Boolean).sort();
  if (!ds.length) return statusFor(t.date, today);
  return today < ds[0] ? 'upcoming' : today > ds[ds.length - 1] ? 'finished' : 'live';
}
function catNorm(c) { // "U12Z" -> "U12Ž", "U16 ženy" -> "U16Ž"
  c = nfc(c).trim();
  let m = c.match(/^(U\d{2})\s*(ženy|dívky|Ž|Z)$/i); if (m) return m[1].toUpperCase() + 'Ž';
  return c;
}
export function seasonOf(date) { const y = +date.slice(0, 4), m = +date.slice(5, 7); const s = m >= 8 ? y : y - 1; return `${s}/${String(s + 1).slice(2)}`; }

/* =============== Pražská beachliga (volejbalpraha.cz) =============== */

// Pair cell "Helena Hnátová (BVŠP)" -> {name, club}
function splitPlayer(s) { s = txt({ textContent: s }); const i = s.indexOf(' ('); if (i < 0) return { name: s, club: '' }; return { name: s.slice(0, i).trim(), club: s.slice(i + 2).replace(/\)\s*$/, '').trim() }; }
function parseResult(s) {
  s = String(s || '').trim(); if (!s) return { sets: null, points: null };
  const m = s.match(/^([\dX]+\s*:\s*[\dX]+)/i); const p = s.match(/\(([^)]*)\)/);
  return { sets: m ? m[1].replace(/\s/g, '') : null, points: p ? p[1].trim().replace(/\b0+(\d)/g, '$1') : null };
}

// Seeds rebuilt from the groups (teams inside a group are listed in seed order). Snake over groups.
export function seedsFromGroups(groups) {
  const G = groups.length; const slot = {};
  groups.forEach((g, gi) => g.teams.forEach((k, r) => { slot[k] = r * G + (r % 2 === 0 ? gi : G - 1 - gi) + 1; }));
  return slot;
}

export function parsePvsDetail(html, id, parseHTML) {
  const d = parseHTML(html);
  const panel = d.querySelector('.tournament-detail') || d.body;
  const p = txt(panel);
  const h1 = txt(d.querySelector('.tournament-detail h1') || d.querySelector('h1'));
  const dm = p.match(/(\d{2})\.(\d{2})\.(\d{4})\s+(\d{1,2}:\d{2})/);
  const date = dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : null;
  const start = dm ? hhmm(dm[4]) : null;
  const kolo = (p.match(/(\d+)\.\s*kolo/i) || [])[1];
  const venue = ((p.match(/Místo:\s*([^,]+)/) || [])[1] || '').trim() || null;
  let category = ((p.match(/Kategorie:\s*(\S+)/) || [])[1] || '').trim();
  if (!category || /:$/.test(category)) category = (h1.match(/(U\d{2}\S*)/) || [])[1] || h1;
  category = catNorm(category);
  const letni = /Letní/i.test(p.slice(0, 200)) || /Letní/i.test(txt(d.querySelector('title')));
  const total = int((txt(d.body).match(/Celkem zaregistrováno týmů:\s*(\d+)/) || [])[1]);

  // pair lists: <h2>Liga N</h2> followed by a table
  const lists = {};
  for (const h2 of d.querySelectorAll('h2')) {
    const lm = txt(h2).match(/^Liga\s+(\d+)$/i); if (!lm) continue;
    let n = h2.nextElementSibling, table = null;
    while (n && n.tagName !== 'H2') { table = n.tagName === 'TABLE' ? n : n.querySelector && n.querySelector('table'); if (table) break; n = n.nextElementSibling; }
    if (!table) continue;
    const head = [...table.querySelectorAll('th')].map(txt);
    const iPts = head.findIndex(h => /Počet bodů/i.test(h));
    const teams = [];
    for (const tr of table.querySelectorAll('tr')) {
      const c = [...tr.querySelectorAll('td')].map(txt); if (c.length < 5) continue;
      const a = splitPlayer(c[2]), b = splitPlayer(c[4]);
      const clubs = [...new Set([a.club, b.club].filter(Boolean))].join(' / ');
      teams.push({ pos: int(c[0]), key: keyOf(a.name, b.name), p1: a.name, p2: b.name, club: clubs, index: num(c[1]), points: iPts >= 0 ? int(c[iPts]) : null });
    }
    lists[lm[1]] = teams;
  }

  // schedules: #tab_liga_N > .box (h3 + table)
  const sched = {};
  for (const tab of d.querySelectorAll('[id^="tab_liga_"]')) {
    const n = (tab.getAttribute('id').match(/tab_liga_(\d+)/) || [])[1]; if (!n) continue;
    const groups = {}, orders = {}, playoff = [];
    for (const box of tab.querySelectorAll('.box')) {
      const h = txt(box.querySelector('h3')); const table = box.querySelector('table'); if (!h || !table) continue;
      const rows = [...table.querySelectorAll('tr')].map(tr => [...tr.children].map(txt));
      let m;
      if ((m = h.match(/^Tabulka zápasů - skupina\s+(\S+)/i))) {
        groups[m[1]] = rows.slice(1).map(r => r[0]).filter(Boolean);
      } else if ((m = h.match(/^Pořadí zápasů - skupina\s+(\S+)/i))) {
        orders[m[1]] = rows.slice(1).filter(r => r.length >= 5).map(r => ({ round: int(r[0]), no: int(r[1]), a: r[2], b: r[3], ...parseResult(r[4]) }));
      } else {
        for (const r of rows.slice(1)) if (r.length >= 5) playoff.push({ stage: h, round: int(r[0]), no: int(r[1]), a: r[2], b: r[3], ...parseResult(r[4]) });
      }
    }
    sched[n] = { groups, orders, playoff };
  }
  const info = pvsInfoLines(html, parseHTML);
  return { id, date, start, kolo, venue, category, letni, total, lists, sched, info };
}

/* ---- per-league day, time and venue from the free-text propositions on the PVS detail page ---- */
// Organisers write this by hand, so the parser is lenient and always keeps the source lines.
export function pvsInfoLines(html, parseHTML) {
  const i = html.indexOf('Typ turnaje'); if (i < 0) return [];
  let j = html.length; for (const end of ['K zaregistrování', 'Celkem zaregistrováno']) { const k = html.indexOf(end, i); if (k > 0 && k < j) j = k; }
  const lm = html.slice(i).search(/<h2[^>]*>\s*Liga\s+\d/i); if (lm > 0 && i + lm < j) j = i + lm;
  const snip = html.slice(i, j).replace(/\s+/g, ' ').replace(/<br\s*\/?>|<\/(p|div|h\d|li|tr)>/gi, '\n');
  const doc = parseHTML(`<!doctype html><html><head></head><body><div>${snip}</div></body></html>`);
  return txtLines((doc.body || doc.documentElement).textContent).slice(1); // first line is "Typ turnaje: A"
}
const txtLines = s => String(s || '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l && !/^[.\s…-]*$/.test(l));
const DATE_RE = /\b(\d{1,2})\.\s?(\d{1,2})\.?(?!\s*(?:\+|a\b|-|–|až|lig|\d))/;
// league numbers a line talks about: "1. a 2.liga", "1.+2. liga", "1.-3. liga", "5. liga", "Liga 3"
export function leagueNums(line) {
  const l = nfc(line).replace(new RegExp(DATE_RE.source, 'g'), ' ');
  const out = new Set(); let m;
  const re = /((?:\d{1,2}\s*\.\s*(?:(?:a|až|\+|,|-|–|&)\s*)?)+)\s*lig/gi;
  while ((m = re.exec(l))) {
    let prev = null, rng = false; const t = /(\d{1,2})\s*\.\s*(a|až|\+|,|-|–|&)?/g; let n;
    while ((n = t.exec(m[1]))) { const v = +n[1]; if (rng && prev != null) for (let x = prev + 1; x < v; x++) out.add(x); out.add(v); prev = v; rng = /^(-|–|až)$/.test(n[2] || ''); }
  }
  const re2 = /\blig[ay]?\s+(?:č\.\s*)?(\d{1,2})\b/gi; while ((m = re2.exec(l))) out.add(+m[1]);
  return [...out].filter(v => v >= 1 && v <= 12);
}
const DAYWORD = /\b(pát(?:ek|ku)|sobot(?:a|u|y)|neděl(?:e|i)|nedele|nedeli)\b/i;
const SHORTDAY = /(?:^|\s)(Pá|So|Ne)\.?\s+\d{1,2}\.\s?\d{1,2}/;
function dayOf(line, date) { // -> 'YYYY-MM-DD' or null; date = tournament start date
  const l = nfc(line);
  const dm = l.match(DATE_RE);
  if (dm && (DAYWORD.test(l) || SHORTDAY.test(l) || l.length < 30)) {
    const y = +date.slice(0, 4), d = `${y}-${String(dm[2]).padStart(2, '0')}-${String(dm[1]).padStart(2, '0')}`;
    if (d >= addDays(date, -2) && d <= addDays(date, 3)) return d;
  }
  const w = (l.match(DAYWORD) || [])[1] || (l.match(SHORTDAY) || [])[1];
  if (!w) return null;
  const wd = /^p/i.test(w) ? 5 : /^s/i.test(w) ? 6 : 0;
  for (let k = -1; k <= 3; k++) { const d = addDays(date, k); if (new Date(d + 'T12:00:00Z').getUTCDay() === wd) return d; }
  return null;
}
const VENUES = ['PBT', 'Braník', 'Strahov', 'Záběhlice', 'Ládví', 'Pankrác', 'Vítkov', 'Kotlářka', 'Pražačka', 'Hagibor', 'Podolí', 'Modřany', 'Radotín', 'Řepy', 'Zbraslav'];
function times(text) {
  text = nfc(text).replace(new RegExp(DATE_RE.source, 'g'), d => ' '.repeat(d.length)); // dates are not times
  const out = []; const re = /(\d{1,2})\s*(?::|h(?=\s*\d{2}\b))\s*(\d{2})|(\d{1,2})\.(\d{2})(?=\s*h)/g; let m;
  while ((m = re.exec(text))) { if (m[3]) { m[1] = m[3]; m[2] = m[4]; } const h = +m[1], mi = +m[2]; if (h > 23 || mi > 59) continue; const before = text.slice(Math.max(0, m.index - 30), m.index); out.push({ t: `${String(h).padStart(2, '0')}:${m[2]}`, pre: /prezence|registrace/i.test(before.split(/začátek|start|zahájení/i).pop()), start: /(začátek|start|zahájení)[^0-9]{0,20}$/i.test(before) }); }
  return out;
}
export function pvsLeagueWhen(lines, n, date) {
  const places = lines.filter(l => /^m[ií]sto kon[aá]n[ií]\s*:/i.test(l)).map(l => l.replace(/^m[ií]sto kon[aá]n[ií]\s*:\s*/i, '').trim());
  const uniqPlaces = [...new Set(places)];
  let cur = null, day = null, venueKey = null; const src = [], own = [], near = [];
  const anyDay = lines.some(l => dayOf(l, date));
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]; const nums = leagueNums(ln); const d = dayOf(ln, date);
    if (d) cur = d;
    if (!nums.includes(n)) continue;
    const block = [ln];
    if (!times(ln).length) for (let k = i + 1; k < lines.length && block.length < 4; k++) { const x = lines[k]; if (leagueNums(x).length || dayOf(x, date) || x.length > 120 || /:\s*$/.test(x) || /^m[ií]sto kon/i.test(x)) break; block.push(x); }
    for (const b of block) if (!src.includes(b)) src.push(b);
    if (!day) day = d || cur;
    own.push(...times(ln)); near.push(...times(block.slice(1).join(' ')));
    if (!venueKey) venueKey = VENUES.find(v => new RegExp(`(^|[^\\p{L}])${v}([^\\p{L}]|$)`, 'iu').test(block.join(' ').replace(/prezence v hale/gi, '')));
  }
  if (!src.length) return null;
  const ts = own.length ? own : near;
  const st = ts.find(x => x.start) || ts.find(x => !x.pre), ci = ts.find(x => x.pre);
  const start = st ? st.t : null, checkin = ci ? ci.t : null;
  if (!day && !anyDay) day = date; // no day named anywhere: one-day tournament
  let venue = null;
  if (venueKey) {
    const m = src.join(' ').match(new RegExp(`((?:\\p{Lu}{2,}\\s+){0,2})${venueKey}`, 'iu'));
    venue = places.find(p => fold(p).includes(fold(venueKey))) || (m ? m[0].trim() : venueKey);
  }
  else if (uniqPlaces.length === 1) venue = uniqPlaces[0];
  const w = { date: day, start, checkin, venue, src };
  if (!venue && uniqPlaces.length > 1) w.places = uniqPlaces;
  return w;
}

// "Němcová, Hnátová" -> team key from the pair list
function labelMatcher(teams) {
  const map = new Map();
  for (const t of teams) { const s = [lastWord(t.p1), lastWord(t.p2)].map(fold).sort().join('|'); map.set(s, t.key); }
  return label => {
    if (!label) return null;
    const parts = nfc(label).split(',').map(x => lastWord(x)).map(fold).sort().join('|');
    if (map.has(parts)) return map.get(parts);
    const one = nfc(label).split(',').map(x => fold(lastWord(x)));
    for (const t of teams) { const s = [lastWord(t.p1), lastWord(t.p2)].map(fold); if (one.every(x => s.includes(x))) return t.key; }
    return null;
  };
}

// Build the data.json tournament object (only leagues with one of the girls)
export function buildPvsTournament(parsed, url, today) {
  const leagues = [];
  for (const [n, list] of Object.entries(parsed.lists).sort((a, b) => +a[0] - +b[0])) {
    if (!list.some(t => isGirl(t.p1) || isGirl(t.p2))) continue;
    const s = parsed.sched[n] || { groups: {}, orders: {}, playoff: [] };
    const toKey = labelMatcher(list);
    const gnames = Object.keys(s.groups).sort();
    const groups = gnames.map(g => ({ name: g, teams: s.groups[g].map(toKey).filter(Boolean), matches: (s.orders[g] || []).map(m => ({ round: m.round, no: m.no, court: null, a: toKey(m.a), b: toKey(m.b), sets: m.sets, points: m.points })) }));
    const playoff = s.playoff.map(m => ({ stage: m.stage, round: m.round, no: m.no, court: null, a: toKey(m.a), b: toKey(m.b), sets: m.sets, points: m.points }));
    const anyPoints = list.some(t => t.points != null);
    let teams, seedNote;
    if (anyPoints && groups.length) { // after the event the site re-sorts the list by result
      const slot = seedsFromGroups(groups);
      const ordered = [...list].sort((a, b) => (slot[a.key] ?? 1e6 + a.pos) - (slot[b.key] ?? 1e6 + b.pos));
      teams = ordered.map((t, i) => ({ seed: i + 1, key: t.key, p1: t.p1, p2: t.p2, club: t.club, index: t.index, points: t.points }));
      seedNote = 'reconstructed';
    } else {
      teams = list.map((t, i) => ({ seed: i + 1, key: t.key, p1: t.p1, p2: t.p2, club: t.club, index: t.index, points: t.points }));
    }
    const lg = { name: `Liga ${n}`, teams, official: groups.length ? { groups, playoff } : null };
    const when = parsed.date && parsed.info ? pvsLeagueWhen(parsed.info, +n, parsed.date) : null;
    if (when) lg.when = when;
    if (seedNote) lg.seedNote = seedNote;
    leagues.push(lg);
  }
  const series = parsed.letni ? 'leto' : 'pbl';
  const t = {
    id: `pvs-${parsed.id}`, source: 'pvs', series, url,
    name: `${series === 'leto' ? 'Letní beachliga' : 'Pražská beachliga'} ${parsed.category}`,
    round: series === 'pbl' && parsed.kolo ? `${parsed.kolo}. kolo ${seasonOf(parsed.date)}` : null,
    category: parsed.category, date: parsed.date, start: parsed.start, venue: parsed.venue,
    status: statusFor(parsed.date, today), system: 'pvs', teamsTotal: parsed.total, leagues
  };
  t.status = tStatus(t, today);
  return t;
}

// Upcoming list on /beach/ : rows [Název, Začátek, Registrace do, Kategorie, Počet týmů, Místo, Detail]
export function parsePvsUpcoming(html, parseHTML) {
  const d = parseHTML(html); const out = [];
  for (const tr of d.querySelectorAll('table tr')) {
    const c = [...tr.querySelectorAll('td')]; if (c.length < 6) continue;
    const a = tr.querySelector('a[href*="/beach/detail/"]'); if (!a) continue;
    const id = (a.getAttribute('href').match(/detail\/(\d+)/) || [])[1];
    const dm = txt(c[1]).match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/); if (!dm) continue;
    out.push({ id, name: txt(c[0]), date: `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`, cat: txt(c[3]) });
  }
  return out;
}
// girls' and mixed youth categories (not boys, not adults)
export const girlsCategory = c => /^U(10|12|14|16|18|20)/i.test(c) && !/M$/i.test(c) || /MIX/i.test(c);

// season ranking /beach/result/{id}?type=A : rows [#, name, club, points]
export function parsePvsRanking(html, parseHTML) {
  const d = parseHTML(html);
  const rows = [...d.querySelectorAll('table tr')].slice(1).map(tr => { const tds = [...tr.querySelectorAll('td')]; const a = tds[1] && tds[1].querySelector('a'); return { c: tds.map(txt), href: a ? a.getAttribute('href') : null }; }).filter(r => r.c.length >= 4);
  return { of: rows.length, rows: rows.map(({ c, href }) => ({ rank: int(c[0]), name: c[1], club: c[2], points: num(c[3]), href })) };
}
export const ABV_ORDER = ['ZKY', 'KKY', 'JKY', 'Z'];

/* =============== ČVS (cvf.cz) =============== */

// tournament list rows: [Turnaj(link), Místo, Datum od, Složka, KAT, ..., Přihlášených dvojic]
export function parseCvfList(html, parseHTML) {
  const d = parseHTML(html); const out = [];
  for (const tr of d.querySelectorAll('table tr')) {
    const c = [...tr.querySelectorAll('td')].map(txt); if (c.length < 5) continue;
    const a = tr.querySelector('a[href*="tournamentId"]'); if (!a) continue;
    const id = (a.getAttribute('href').match(/tournamentId=(\d+)/) || [])[1];
    const dm = c[2].match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/); if (!dm) continue;
    out.push({ id, name: c[0], place: c[1], date: `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`, folder: c[3], cat: c[4] });
  }
  return out;
}
// every tournament the ČVS list files under "národní" (the list's own filter), youth women categories; not by name
export const cvfCandidate = r => /národní/i.test(r.folder) && (/U(14|16|18|20)\s*(ženy|dívky)/i.test(r.cat) || SENIORS && /^\s*(U2[1-3]\s*)?ženy\s*$/i.test(r.cat));

export function parseCvfDetail(html, parseHTML) {
  const d = parseHTML(html);
  const h1 = txt(d.querySelector('h1'));
  const body = txt(d.querySelector('main') || d.body);
  const [title, place] = h1.split(' / ').map(x => (x || '').trim());
  const dm = body.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  const date = dm ? `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}` : null;
  const kat = (body.match(/kategorie:\s*(U\d{2}\s*(?:ženy|dívky))/i) || [])[1] || ((title.match(/U\d{2}/) || [])[0] ? title.match(/U\d{2}/)[0] + ' ženy' : 'Ženy');
  const sheetA = [...d.querySelectorAll('a')].find(a => /docs\.google\.com\/spreadsheets/.test(a.getAttribute('href') || ''));
  const propA = [...d.querySelectorAll('a')].find(a => /\.pdf(\?|$)/i.test(a.getAttribute('href') || '') && /propozic/i.test((a.getAttribute('href') || '') + ' ' + txt(a)));
  const propozice = propA ? propA.getAttribute('href') : null;
  const sheet = sheetA ? sheetA.getAttribute('href') : null;
  const level = ((title.match(/\((celostátní|oblastní|halový)[^)]*\)/i) || [])[1] || (/Mistrovství|MČR/i.test(title) ? 'MČR' : '')).toLowerCase().replace('mčr', 'MČR') || null;
  const name = title.replace(/\s*\((celostátní|oblastní|halový)[^)]*\)\s*/i, ' ').replace(/\s+/g, ' ').trim() + (/ženy/i.test(title) ? '' : ' ženy');
  // registered pairs (before the sheet exists): any table whose rows hold two "Jméno" columns
  const pairs = [];
  for (const t of d.querySelectorAll('table')) {
    const head = [...t.querySelectorAll('th')].map(txt);
    const iN = head.reduce((a, h, i) => (/^Jméno$/i.test(h) ? a.concat(i) : a), []);
    if (iN.length < 2) continue;
    const iB = head.findIndex(h => /^Body/i.test(h));
    let section = null; // rows "Hlavní soutěž" / "Kvalifikace" / "Náhradníci" split the start list
    for (const tr of t.querySelectorAll('tr')) {
      const c = [...tr.querySelectorAll('td, th')].map(txt);
      const one = c.filter(Boolean); if (one.length === 1 && /^(Hlavní soutěž|Kvalifikace|Náhradníci)$/i.test(one[0])) { section = one[0]; continue; }
      if (!tr.querySelector('td')) continue; const d = [...tr.querySelectorAll('td')].map(txt);
      if (d.length > iN[1]) pairs.push({ no: int(d[0]), p1: d[iN[0]], p2: d[iN[1]], index: iB >= 0 ? num(d[iB]) : null, section });
    }
    break;
  }
  return { title, place, date, category: catNorm(kat), sheet, propozice, level, name, pairs, girls: hasGirl(body) };
}

// ČVS propositions (PDF text): when qualification and main draw start, their models and sizes, venue
// PDF text extraction splits words at letters with diacritics ("p ř ípadná", "sout ěž"): glue such pieces back
const DIA = 'ÁČĎÉĚÍŇÓŘŠŤÚŮÝŽáčďéěíňóřšťúůýž';
export function fixPdfSplits(s) {
  const lone = new RegExp(`^[${DIA}]{1,3}[,.;:)]?$`);
  return nfc(s).split('\n').map(line => {
    const parts = line.split(/( +)/);
    for (let i = 0; i < parts.length; i += 2) {
      if (!lone.test(parts[i])) continue;
      if (i > 0 && parts[i - 1] === ' ') parts[i - 1] = '';
      if (i + 1 < parts.length && parts[i + 1] === ' ' && !/[,.;:)]$/.test(parts[i]) && /^[a-zà-ž]/i.test(parts[i + 2] || '')) parts[i + 1] = '';
    }
    return parts.join('');
  }).join('\n');
}
export function parseCvfProps(text, tDate) {
  const T = fixPdfSplits(text).replace(/\s+/g, ' ').replace(/ ([,.;:)])/g, '$1');
  const y = tDate ? tDate.slice(0, 4) : null;
  const day = (d, m) => y ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  const stage = re => { const m = T.match(re); return m ? { date: day(m[1], m[2]), start: `${m[3].padStart(2, '0')}:${m[4]}`, src: m[0].trim() } : null; };
  const q = stage(/(\d{1,2})\.\s?(\d{1,2})\.?\s*[^\d\s–-]*\s*[–-]?\s*(?:případná\s+)?kvalifikace[^0-9]{0,30}?(\d{1,2})[:.](\d{2})/i);
  const hs = stage(/(\d{1,2})\.\s?(\d{1,2})\.?\s*[^\d\s–-]*\s*[–-]?\s*hlavní soutěž[^0-9]{0,30}?(\d{1,2})[:.](\d{2})/i);
  const qm = T.match(/kvalifikace pro (\d+) dvojic[^)]{0,80}?model\s+(Q\d+[\w-]*)/i);
  const hm = T.match(/hlavní soutěž pro (\d+) dvojic[\s\S]{0,300}?model\s+(H\d+[\w-]*)/i);
  const fromQ = (T.match(/(\d+) dvojic z kvalifikace/i) || [])[1];
  const venue = ((T.match(/MÍSTO KONÁNÍ\s+(.+?)(?:,\s*N\d{1,2}°|\s+POŘADATEL|$)/i) || [])[1] || '').trim() || null;
  if (q && qm) Object.assign(q, { size: +qm[1], model: qm[2] });
  if (hs && hm) Object.assign(hs, { size: +hm[1], model: hm[2], fromQ: fromQ ? +fromQ : null });
  return { q, hs, venue };
}
// ČVS model code from the propositions -> template the app knows (same seeding and match numbers)
export function cvfModelSystem(model) {
  if (!model) return null;
  if (/^Q18-skup/i.test(model)) return 'cvf-q18';
  if (/^H16d?-?(mod)?skup(mod)?/i.test(model)) return 'cvf-h16-skupmod';
  if (/^H24-2KO/i.test(model)) return 'cvf-h24-2ko';
  return null;
}

// minimal CSV parser (gviz output: every field quoted)
export function parseCSV(s) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (ch !== '\r') f += ch;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
export const sheetId = url => (String(url || '').match(/spreadsheets\/d\/([\w-]+)/) || [])[1];
export const gvizUrl = (id, sheet) => `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheet)}`;
// sheets write either "First Last" or "Last First" (decided per sheet by majority of surname-looking tokens)
const surnameLike = w => /(ová|ská|cká|á|ů)$/i.test(w);
export function surnameFirst(names) { let f = 0, l = 0; for (const n of names) { const t = nfc(n).trim().split(/\s+/); if (t.length < 2) continue; if (surnameLike(t[0])) f++; if (surnameLike(t[t.length - 1])) l++; } return f > l; }
export function personName(n, sf) { const t = nfc(n).trim().split(/\s+/); if (sf && t.length >= 2) t.push(t.shift()); return t.join(' '); }
const rawPersons = s => nfc(s).split('/').map(x => x.trim()).filter(Boolean);
const pairName = (s, sf) => rawPersons(s).map(x => personName(x, sf));

// startovní listina: [č., "First Last / First Last", Body, Poznámka]
export function parseStartList(rows) {
  const data = rows.filter(r => int(r[0]) && r[1] && r[1].includes('/'));
  const sf = surnameFirst(data.flatMap(r => rawPersons(r[1])));
  const teams = [];
  for (const r of data) {
    const [p1, p2] = pairName(r[1], sf);
    const t = { seed: int(r[0]), key: keyOf(p1, p2), p1, p2, club: '', index: num(r[2]) };
    if (r[3] && r[3].trim()) t.note = r[3].trim();
    teams.push(t);
  }
  teams.surnameFirst = sf;
  return teams;
}
// utkání rows: [Č., Kolo, Datum, Čas, Hř., Tým 1, vs, Tým 2, s1, :, s2, (, v1, ',', v2, ',', v3, ), ..., c22-24 team1 pts, c25-27 team2 pts]
export function parseMatches(rows, teams) {
  const byName = new Map(teams.map(t => [fold(`${t.p1} / ${t.p2}`), t.key]));
  const byLast = new Map(teams.map(t => [[lastWord(t.p1), lastWord(t.p2)].map(fold).sort().join('|'), t.key]));
  const sf = !!teams.surnameFirst;
  const key = s => { if (!s || !s.trim()) return null; const k = byName.get(fold(s)); if (k) return k; const [a, b] = pairName(s, sf); return a && b ? byLast.get([lastWord(a), lastWord(b)].map(fold).sort().join('|')) || null : null; };
  const out = [];
  for (const r of rows) {
    const no = int(r[0]); if (!no || !r[1]) continue;
    const s1 = r[8], s2 = r[10];
    const sets = s1 !== '' && s1 != null && s2 !== '' && s2 != null && /^\d+$/.test(String(s1).trim()) && /^\d+$/.test(String(s2).trim()) ? `${String(s1).trim()}:${String(s2).trim()}` : null;
    let points = null;
    if (sets) {
      const a = [r[22], r[23], r[24]].map(int), b = [r[25], r[26], r[27]].map(int);
      let ps = [];
      for (let i = 0; i < 3; i++) if (a[i] != null && b[i] != null && (a[i] || b[i])) ps.push(`${a[i]}:${b[i]}`);
      if (!ps.length) { // derive from the signed per-set values (team 1 view)
        [r[12], r[14], r[16]].forEach((v, i) => { const n = int(v); if (n == null) return; const T = i < 2 ? 21 : 15; const w = Math.max(T, Math.abs(n) + 2); ps.push(n >= 0 ? `${w}:${n}` : `${Math.abs(n)}:${w}`); });
      }
      points = ps.length ? ps.join(', ') : null;
    }
    out.push({ tid: 'M' + no, no, round: String(r[1]).trim(), date: r[2] || null, time: hhmm(r[3]), court: int(r[4]), a: key(r[5]), b: key(r[7]), sets, points });
  }
  return out;
}
export function cvfSystem(stage, teams, matches) {
  const rounds = new Set(matches.map(m => m.round));
  if (stage === 'HS' && teams.length === 16 && rounds.has('A-I') && rounds.has('A-W')) return 'cvf-h16-skupmod';
  if (stage === 'HS' && teams.length === 24 && rounds.has('IV') && rounds.has('17')) return 'cvf-h24-2ko';
  // Q18-skup: 6 groups of 3 (A-I .. F-III); with fewer than 18 pairs the missing seeds are byes
  if (stage === 'Q' && teams.length <= 18 && teams.length >= 7 && rounds.has('A-I') && rounds.has('F-III')) return 'cvf-q18';
  return 'cvf';
}

/* =============== validation =============== */
export function validate(data, prev) {
  const errs = [];
  const ids = new Set();
  for (const t of data.tournaments) {
    if (ids.has(t.id)) errs.push('duplicate id ' + t.id); ids.add(t.id);
    for (const l of t.leagues || []) {
      const keys = new Set(l.teams.map(x => x.key));
      const ms = [...((l.official && l.official.groups) || []).flatMap(g => g.matches), ...((l.official && l.official.playoff) || []), ...((l.official && l.official.matches) || [])];
      for (const m of ms) for (const k of [m.a, m.b]) if (k && !keys.has(k)) errs.push(`${t.id} ${l.name}: unknown team ${k}`);
      if (t.status !== 'finished' && !l.teams.some(x => isGirl(x.p1) || isGirl(x.p2))) errs.push(`${t.id} ${l.name}: no girl in a not-finished league`);
    }
  }
  if (prev && data.tournaments.length < prev.tournaments.length) errs.push(`tournament count dropped ${prev.tournaments.length} -> ${data.tournaments.length}`);
  if (!data.profiles) errs.push('profiles missing');
  return errs;
}
