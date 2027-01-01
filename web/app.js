const $ = id => document.getElementById(id), store = { get: k => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} } };
const V = document.currentScript.dataset.v;
let D, sky = null, here = null, skip = 0, alt = 0, shown = null, turn = 0, cur = null, live = false, ret = 0, late = '';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` };
const dist = (a, b) => { const r = Math.PI / 180, x = (a[0] - b[0]) * r * Math.cos((a[1] + b[1]) / 2 * r), y = (a[1] - b[1]) * r; return 6371000 * Math.hypot(x, y) };
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h = Math.imul(h ^ h >>> 15, 2246822507); return (h ^ h >>> 13) >>> 0 };
const seat = top => top || innerWidth >= 860 ? document.querySelector('.top').append($('msg')) : $('act').firstElementChild.after($('msg')); // 폰에서는 안내를 동네와 등불 단추 아래에 둔다
const clock = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const say = (t, bad) => { $('msg').textContent = t; $('msg').className = bad ? 'bad' : '' };

// 지하철 시간(분). 타고 내리는 데 4분, 갈아탈 때는 환승 시간에 기다리는 3분을 더한다
let reached = {};
function subway(o) {
  const key = o.p.join(); if (reached.key === key) return reached.min;
  const N = D.net, K = N.lines.length, next = {}, at = {}, best = {}, min = {}, todo = [], done = new Set();
  const join = (a, b, t) => { (next[a] ||= []).push([b, t]); (next[b] ||= []).push([a, t]) };
  for (const [l, x, y, t] of N.edges) { join(x * K + l, y * K + l, t); (at[x] ||= new Set()).add(l); (at[y] ||= new Set()).add(l) }
  const change = Object.fromEntries(N.change.map(([x, p, q, t]) => [[x, p, q], t]));
  for (const x in at) { const L = [...at[x]].sort((a, b) => a - b); L.forEach((p, i) => L.slice(i + 1).forEach(q => join(x * K + p, x * K + q, (change[[x, p, q]] ?? 180) + 180))) }
  // 역이 아닌 곳에서 나서면 가까운 역 세 곳까지 걸어가 본다
  const from = N.names.includes(o.name) ? [[o.name, 0]] : Object.entries(D.stations).filter(([n]) => N.names.includes(n)).map(([n, p]) => [n, dist(p, o.p) * 1.3 / 67 * 60]).sort((a, b) => a[1] - b[1]).slice(0, 3).filter(([, t]) => t < 2400);
  for (const [n, t] of from) { const x = N.names.indexOf(n); for (const l of at[x]) { best[x * K + l] = t; todo.push(x * K + l) } }
  while (todo.length) {
    const u = todo.splice(todo.reduce((m, v, i) => best[v] < best[todo[m]] ? i : m, 0), 1)[0]; if (done.has(u)) continue; done.add(u);
    for (const [v, t] of next[u]) if (!(best[v] <= best[u] + t)) { best[v] = best[u] + t; todo.push(v) }
  }
  for (const k in best) { const n = N.names[Math.floor(k / K)]; min[n] = Math.min(min[n] ?? Infinity, Math.ceil(best[k] / 60 + 4)) }
  reached = { key, min }; return min;
}
// 연결망에 없는 역은 직선거리로 어림한다: 타고 내리는 12분에 분당 500m
function ride(o, name, p) {
  const m = dist(o.p, p) * 1.3, walk = Math.round(m / 67), train = subway(o)[name] ?? Math.round(12 + m / 500);
  return walk <= 20 ? Math.min(walk, train) : train;
}

// 시간 안에 되는 코스들. 모두 넘치면 limit 없이 부를 때만 돌려준다
function plans(c, from, limit = Infinity) {
  return c.v.map((v, i) => { const go = ride(from, v.s[0], v.a), back = ride(from, v.s[1], v.b); return { c, i, go, back, walk: v.w, ai: v.n, late: v.late, total: go + v.m + back } }).filter(p => p.total <= limit);
}

// 나서서 돌아올 때까지의 예보. 가게 안은 실내이니, 궂으면 바깥에서 걷는 시간을 줄인다
function weather(start, budget, tomorrow) {
  if (!sky) return null;
  const a = Math.floor(start / 60) + (tomorrow ? 24 : 0), cut = k => sky[k].slice(a, a + Math.ceil(budget / 60) + 1).filter(v => v !== null);
  const feel = cut('apparent_temperature'), code = cut('weather_code'), rain = Math.max(...cut('precipitation_probability')), wet = Math.max(...cut('precipitation'));
  if (!feel.length || !code.length) return null;
  const low = Math.round(Math.min(...feel)), high = Math.round(Math.max(...feel)), day = tomorrow ? '내일' : '오늘';
  if ((rain >= 60 || wet >= .5) && code.some(c => c >= 71 && c <= 77 || c === 85 || c === 86)) return { bad: true, text: `${day} 이 시간엔 눈 예보` };
  if (rain >= 60 || wet >= .5) return { bad: true, text: `${day} 이 시간엔 비 예보` };
  if (low <= -10) return { bad: true, text: `${day} 체감 ${low}도` };
  if (high >= 33) return { bad: true, text: `${day} 체감 ${high}도` };
  return { bad: false, text: `${day} 체감 ${low === high ? low : `${low}~${high}`}도, 비 소식 없음` };
}

// 궂은 날엔 15분 이하로 걷는 곳, 17시 전에는 고깃집이 아닌 곳을 먼저 본다. 그런 곳이 없으면 조건을 푼다
const prefer = (list, bad, start) => [bad && (p => p.walk <= 15), p => !p.late || start + p.go >= 1020].filter(Boolean).reduce((l, ok) => l.some(ok) ? l.filter(ok) : l, list);

function choose(from, budget, name, bad, start) {
  const been = store.get('been') || [], seen = store.get('seen') || {}, day = today();
  const recent = Object.entries(seen).filter(([d]) => d !== day).map(([, k]) => k);
  const fit = D.courses.filter(c => !been.includes(c.k)).map(c => { return prefer(plans(c, from, budget), bad, start).sort((x, y) => y.ai - x.ai || x.walk - y.walk)[0] }).filter(Boolean);
  const fresh = fit.filter(p => !recent.includes(p.c.k)), open = fresh.length ? fresh : fit, pool = prefer(open, bad, start);
  // 출발지에서 가까운 동네(시간이 길수록 넓게) 중 함께 고른 AI 가 많은 절반에서, 날짜와 조건으로 정해지는 순서대로 하나
  const near = pool.sort((x, y) => x.go + x.back - y.go - y.back).slice(0, Math.ceil(budget / 10)), key = p => hash([day, name, ret, p.c.k].join());
  const top = near.sort((x, y) => y.ai - x.ai || x.total - y.total).slice(0, Math.max(6, Math.ceil(near.length / 2))).sort((x, y) => key(x) - key(y));
  return { p: top[skip % (top.length || 1)] };
}

// 서울 지도: 돌아올 시각까지 다녀올 수 있는 동네만 켠다. '지금 나서기'이면 시간이 흐르며 하나씩 꺼진다
const mins = id => { const [h, m] = ($(id).value || '11:30').split(':').map(Number); return h * 60 + m };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() };
const left = () => (ret - mins('d') + 1440) % 1440;
const hours = m => m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`;
const dong = c => c.k.split('-').pop(), josa = (w, a, b) => w + ((w.charCodeAt(w.length - 1) - 44032) % 28 ? a : b);
const origin = () => { const n = $('o').value.trim(), name = D.stations[n] ? n : n + '역', p = here || D.stations[name]; return p && { p, name: here ? '' : name } };
function setReturn(m) { ret = (m + 1440) % 1440; $('r').value = clock(ret); store.set('ret', { day: today(), ret }) }
function lights() {
  const from = origin(), budget = left(), been = store.get('been') || [];
  $('b').value = budget; $('b').setAttribute('aria-valuetext', `${clock(ret)}까지 ${hours(budget)}`); $('now').hidden = live;
  if (!from) return;
  const need = D.courses.map(c => been.includes(c.k) ? Infinity : Math.min(...plans(c, from).map(p => p.total))), on = need.map(n => n <= budget), count = on.filter(Boolean).length;
  const last = need.reduce((a, n, i) => on[i] && (a < 0 || n > need[a]) ? i : a, -1);
  if (!$('lamps').childElementCount) $('lamps').innerHTML = D.courses.map(c => `<circle cx="${c.g[0]}" cy="${c.g[1]}" r="6"/>`).join('');
  [...$('lamps').children].forEach((e, i) => e.setAttribute('class', (been.includes(D.courses[i].k) ? 'been' : on[i] ? 'on' : '') + (shown && shown.c === D.courses[i] ? ' pick' : '')));
  const [x0, y0, x1, y1, w, h] = D.box, x = (from.p[0] - x0) / (x1 - x0) * w, y = (y1 - from.p[1]) / (y1 - y0) * h;
  $('home').setAttribute('transform', `translate(${x} ${y})`);
  $('name').textContent = shown ? dong(shown.c) : '';
  if (shown) { $('name').setAttribute('x', Math.min(w - 40, Math.max(40, shown.c.g[0]))); $('name').setAttribute('y', shown.c.g[1] < 40 ? shown.c.g[1] + 27 : shown.c.g[1] - 14) }
  $('count').innerHTML = `<b>${hours(budget)}</b>이면 ${count}곳`;
  const wait = last < 0 ? 0 : budget - need[last], who = last < 0 ? '' : dong(D.courses[last]);
  $('next').textContent = (last < 0 ? '켜진 동네가 없습니다. 돌아올 시각을 늦춰 보세요.' : live ? `${wait + 1}분 뒤 ${josa(who, '이', '가')} 꺼집니다. 30분 뒤에는 ${need.filter(n => n <= budget - 30).length}곳만 남습니다.` : `시간을 줄이면 ${who}부터 꺼집니다.`) + (been.length ? ` 파란 점은 다녀온 ${been.length}곳.` : '');
}

async function show() {
  const act = $('act'); $('pick').after(act);
  const mine = ++turn, name = $('o').value.trim(), from = origin(), budget = left(), start = mins('d');
  act.hidden = true; shown = null; lights();
  const fail = t => { seat(true); cur = null; $('pick').hidden = true; say(late + t, true); late = '' };
  if (!from) return fail(`‘${name}’은 역 목록에 없습니다. 수도권 전철역 이름으로 넣어 주세요. 경의중앙선에만 있는 역은 아직 없습니다.`);
  const [wanted, no] = decodeURIComponent(location.hash.slice(1)).split('/'), forced = D.courses.find(c => c.k === wanted);
  const tomorrow = !live && start < nowMin() - 5, air = weather(start, budget, tomorrow);
  // 고른 동네는 시간 안에 되는 동안 그대로 둔다
  if (!forced && !(cur && plans(cur.c, from, budget).length)) cur = choose(from, budget, name.replace(/역$/, ''), air && air.bad, start).p;
  const c = forced || cur && cur.c;
  let ways = c ? plans(c, from, budget) : [];
  if (forced && !ways.length) ways = plans(forced, from);
  const first = Math.max(0, ways.findIndex(w => w.i === (forced ? no - 1 : cur && cur.i))), p = ways[(first + alt) % ways.length];
  if (!p) return fail('그때까지 다녀올 새 동네가 없습니다. 돌아올 시각을 늦추거나 다른 역으로 바꿔 보세요.');
  const slow = setTimeout(() => { seat(true); say('동네를 불러오는 중입니다. 조금 걸리고 있어요.') }, 1500);
  try {
    const r = await fetch(p.c.p + (p.i ? `${p.i + 1}.html` : '') + `?${V}`); if (!r.ok) throw 0;
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    if (mine !== turn) return;
    const art = document.adoptNode(doc.querySelector('article'));
    art.querySelectorAll('a[href^="../../"]').forEach(a => a.setAttribute('href', a.getAttribute('href').slice(6)));
    const last = art.querySelector('li:nth-last-child(3) .ad'); last.insertAdjacentHTML('afterend', '<p class="leave" hidden><span></span> <button type="button" id="bell">캘린더에 알림 넣기</button></p>');
    $('pick').replaceChildren(art); $('pick').hidden = false;
  } catch { if (mine === turn) { seat(true); $('pick').hidden = true; say('동네 정보를 불러오지 못했습니다. 연결을 확인하고 다시 열어 주세요.', true) } return } finally { clearTimeout(slow) }
  $('pick').querySelector('.plate').after(act);
  shown = Object.assign(p, { forced, tomorrow, air, chosen: p === ways[first] }); seat(); act.hidden = false; lights(); paint();
  $('done').textContent = (store.get('been') || []).includes(p.c.k) ? '다녀온 표시 지우기' : '다녀왔어요';
  $('alt').hidden = ways.length < 2; $('alt').textContent = `이 동네 다른 가게 ${alt % ways.length + 1}/${ways.length}`;
  $('bell').onclick = () => remind(p); $('light').hidden = $('quick').hidden = false;
  if (!forced) { const seen = store.get('seen') || {}; seen[today()] = p.c.k; store.set('seen', Object.fromEntries(Object.entries(seen).slice(-14))) }
}

// 시각이 들어가는 글을 다시 쓴다. 시간이 흐르면 이것만 부른다
function paint() {
  const p = shown, start = mins('d'), budget = left(), arrive = start + p.go, over = p.total - budget, times = [...$('pick').querySelectorAll('time')], { air } = p;
  times.forEach(t => t.textContent = clock(arrive + +t.dataset.off));
  $('pick').querySelector('.trip').replaceChildren(clock(start), Object.assign(document.createElement('i'), { textContent: ' → ' }), Object.assign(document.createElement('strong'), { textContent: `${clock(start + p.total)} 귀가` }));
  // 마지막 걷기와 돌아오는 시간을 거꾸로 빼면 카페에서 일어나야 하는 시각
  const [cafe, off] = times.slice(-2).map(t => +t.dataset.off); p.leave = ret - p.back - (off - cafe - 40);
  const box = $('pick').querySelector('.leave'); box.hidden = over > 0; $('act').firstElementChild.hidden = over > 0; $('light').textContent = `탁자 등불 켜기 · ${clock(p.leave + 1440)}에 꺼짐`; box.firstElementChild.innerHTML = `늦어도 <b>${clock(p.leave + 1440)}</b>에는 일어나야 ${clock(ret)}까지 돌아옵니다.`;
  const stale = (Date.now() - new Date(D.week + 'T00:00+09:00')) / 864e5 > 14 ? ` 추천은 ${D.week} 주 측정이라 오래됐을 수 있습니다.` : '';
  const walk = air ? `${air.text}. ${air.bad && !p.forced && p.chosen && p.walk <= 15 ? `그래서 밖에서 ${p.walk}분만 걷는 곳으로 골랐습니다.` : `밖에서 걷는 시간은 ${p.walk}분입니다.`}` : `밖에서 걷는 시간은 ${p.walk}분입니다.`;
  const go = over > 0 ? `${clock(ret)}까지 돌아오기에는 ${over}분 모자랍니다.` : `${p.tomorrow ? '내일 ' : ''}늦어도 ${clock(start + budget - p.total)}에 나서면 됩니다.`;
  const shut = arrive % 1440 < 630 || arrive % 1440 > 1200 ? ` ${clock(arrive)}에 도착하면 식당이 닫았을 수 있으니 먼저 확인하세요.` : p.late && arrive < 1020 ? ' 고깃집은 오후 늦게 여는 곳이 많으니 먼저 확인하세요.' : '';
  say(`${late}${go} ${walk}${shut}${stale}`, over > 0); late = '';
}

// 1분마다: 불을 다시 켜고, 고른 동네가 꺼졌으면 다른 곳을 고른다
function tick() {
  if (!D || !live || nowMin() === mins('d')) return;
  $('d').value = clock(nowMin()); lights();
  if (!shown) return;
  if (shown.forced || shown.total <= left()) return paint();
  late = `${josa(dong(shown.c), '은', '는')} 이제 늦었습니다. `; cur = null; alt = 0; show();
}

// 일어날 시각을 휴대폰 캘린더에 넣는 파일. 5분 전과 제때 두 번 알린다
function remind(p) {
  const d = new Date(); d.setHours(0, p.leave + (p.tomorrow || p.leave < mins('d') ? 1440 : 0), 0, 0); const stamp = t => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
  const bell = t => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:마실', `TRIGGER:${t}`, 'END:VALARM'];
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//masil//KO', 'BEGIN:VEVENT', `UID:${+d}-masil`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(d)}`, `DTEND:${stamp(+d + 6e5)}`, `SUMMARY:이제 일어날 시간 (${clock(ret)}까지 돌아가기)`, `DESCRIPTION:${dong(p.c)} 마실`, ...bell('-PT5M'), ...bell('PT0M'), 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/calendar' })), download: 'masil.ics' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
}

// 탁자 등불: 켜진 동네의 노란 점이 화면을 채웠다가 일어날 시각까지 줄어들고, 꺼지면 열 걸음 걸을 때까지 소리를 낸다
let lamp = null;
const leaveAt = p => new Date().setHours(0, p.leave + (p.tomorrow || p.leave < mins('d') ? 1440 : 0), 0, 0);
const trip = p => ({ name: dong(p.c), st: p.c.v[p.i].s[1], at: p.c.v[p.i].b, home: ret, begin: Date.now(), end: leaveAt(p) });
async function light(t, quick) {
  const box = $('lamp'), sound = window.AudioContext && new AudioContext(), real = t.end - Date.now();
  if (quick) t = { ...t, begin: Date.now(), end: Date.now() + 1e4 }; else store.set('trip', t);
  lamp = { t, quick, real, sound, steps: 0, out: false, seen: Date.now() + 5e3, mean: 9.8, last: 0 };
  box.className = 'held'; box.showModal(); draw();
  lamp.timer = setInterval(draw, 200);
  // 아이폰은 눌렀을 때 물어봐야 움직임을 알려 준다. 안 되면 화면을 눌러 걸음을 센다
  try { if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) await DeviceMotionEvent.requestPermission() } catch {}
  addEventListener('devicemotion', moved); awake();
}
async function awake() { try { if (lamp && !lamp.lock && !document.hidden) { lamp.lock = await navigator.wakeLock.request('screen'); lamp.lock.onrelease = () => { if (lamp) lamp.lock = null } } } catch {} }
function draw() {
  const { t, quick, real } = lamp, box = $('lamp'), now = Date.now(), r = Math.max(0, Math.min(1, (t.end - now) / (t.end - t.begin)));
  if (lamp.out) return;
  if (now >= t.end) return ring();
  box.style.setProperty('--r', r); box.classList.toggle('held', now < lamp.seen);
  box.querySelector('.lt').innerHTML = `<b>${hours(Math.ceil((quick ? real * r : t.end - now) / 6e4))}</b>${quick ? '10초 미리 보기' : `${clock(new Date(t.end).getHours() * 60 + new Date(t.end).getMinutes())}에 꺼집니다`}`;
}
function ring() {
  lamp.out = true; $('lamp').className = 'out'; step(0);
  const note = () => {
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    if (!lamp.sound) return;
    [[660, 0], [880, .22]].forEach(([f, at]) => { const o = lamp.sound.createOscillator(), g = lamp.sound.createGain(), s = lamp.sound.currentTime + at; o.frequency.value = f; g.gain.setValueAtTime(.001, s); g.gain.exponentialRampToValueAtTime(.25, s + .03); g.gain.exponentialRampToValueAtTime(.001, s + .5); o.connect(g).connect(lamp.sound.destination); o.start(s); o.stop(s + .5) });
  };
  note(); lamp.bell = setInterval(note, 1800);
}
function step(n) {
  const { t, quick } = lamp, box = $('lamp'); lamp.steps = Math.min(10, lamp.steps + n);
  box.querySelectorAll('.steps i').forEach((e, i) => e.className = i < lamp.steps ? 'on' : '');
  if (lamp.steps < 10) return box.querySelector('.lt').innerHTML = `<b>일어날 시각입니다</b>폰을 들고 ${10 - lamp.steps}걸음 걸으면 소리가 멈춥니다.`;
  clearInterval(lamp.bell); box.className = 'out done';
  box.querySelector('.lt').innerHTML = `<b>${t.st}으로</b>${quick ? '미리 보기가 끝났습니다.' : `지금 걸으면 ${clock(t.home)}까지 돌아옵니다.`}`;
  $('walk').href = `https://map.kakao.com/link/to/${encodeURIComponent(t.st)},${t.at[1]},${t.at[0]}`;
  if (!quick) store.set('trip', null);
}
// 놓여 있으면 빛만, 들면 남은 시간. 꺼진 뒤에는 걸음마다 몸이 오르내리는 것을 센다
function moved(e) {
  const a = e.accelerationIncludingGravity; if (!lamp || !a || a.x === null) return;
  const g = Math.hypot(a.x, a.y, a.z), now = Date.now(), d = g - lamp.mean; lamp.mean += d * .1;
  if (Math.abs(d) > .6) lamp.seen = now + 4e3;
  if (lamp.out && lamp.steps < 10 && d > 1.3 && now - lamp.last > 320) { lamp.last = now; step(1) }
}
function dark() { if (!lamp) return; clearInterval(lamp.timer); clearInterval(lamp.bell); removeEventListener('devicemotion', moved); if (lamp.lock) lamp.lock.release(); if (lamp.sound) lamp.sound.close(); lamp = null; going() }
// 카페에서 다시 열었을 때 이어서 켤 수 있게 남겨 둔 마실
function going() {
  const t = store.get('trip'), on = t && Date.now() < t.end; $('trip').hidden = !on;
  if (on) $('trip').firstElementChild.innerHTML = `<b>${t.name}</b> 마실 중. ${clock(new Date(t.end).getHours() * 60 + new Date(t.end).getMinutes())}에 일어나야 합니다.`;
}

// 여는 장면: 화면을 채운 등불이 줄어들어 지도 속 오늘의 동네 점이 된다. 누르면 바로 넘어간다
async function dawn() {
  const root = document.documentElement, box = $('dawn'), light = box.firstElementChild; if (!root.classList.contains('intro')) return;
  const end = () => { root.classList.remove('intro', 'rise') };
  if (shown && $('trip').hidden) {
    await new Promise(r => { box.onclick = r; setTimeout(r, Math.max(0, 1900 - performance.now())) });
    const at = $('lamps').querySelector('.pick'), to = at && at.getBoundingClientRect(); if (!to) return end();
    light.style.transform = `translate(${to.x + to.width / 2 - innerWidth / 2}px, ${to.y + to.height / 2 - innerHeight / 2}px) scale(${to.width / light.offsetWidth})`;
    root.classList.add('rise'); box.onclick = end; await new Promise(r => setTimeout(r, 1150));
  }
  end();
}

const redo = () => { if (location.hash) history.replaceState(null, '', location.pathname); skip = alt = 0; cur = null; show() };
const habit = () => { const h = store.get('habit') || {}; h[new Date().getDay()] = { day: today(), from: here ? '' : $('o').value.trim(), ret }; store.set('habit', h) };
$('o').onchange = () => { here = null; store.set('from', $('o').value.trim()); habit(); location.hash ? show() : redo() };
$('o').onfocus = () => $('o').select();
$('d').onchange = () => { live = false; redo() };
$('r').onchange = () => { setReturn(mins('r')); habit(); redo() };
$('now').onclick = () => { live = true; $('d').value = clock(nowMin()); if (left() > 600) setReturn(Math.ceil((nowMin() + 180) / 10) * 10); redo() };
$('b').oninput = () => { if (!D) return; setReturn(Math.ceil((mins('d') + +$('b').value) / 5) * 5); lights() };
$('map').onclick = e => {
  // 손가락으로 점을 정확히 짚기 어려워 가장 가까운 켜진 동네를 고른다
  if (!D) return;
  const r = $('map').getBoundingClientRect(), k = D.box[4] / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k + 12;
  const near = [...$('lamps').children].map((c, i) => [Math.hypot(D.courses[i].g[0] - x, D.courses[i].g[1] - y), i, c]).filter(([d, , c]) => d < 22 && /on|been/.test(c.getAttribute('class'))).sort((a, b) => a[0] - b[0])[0];
  if (near) { alt = 0; location.hash = D.courses[near[1]].k }
};
$('b').onchange = () => { $('b').oninput(); location.hash ? show() : redo() };
$('f').onsubmit = e => { e.preventDefault(); $('o').blur() };
$('alt').onclick = () => { alt++; show() };
$('skip').onclick = () => { alt = 0; if (location.hash) history.replaceState(null, '', location.pathname); skip++; cur = null; show(); scrollTo({ top: 0 }) };
$('done').onclick = () => {
  alt = 0; const old = store.get('been') || [], undo = old.includes(shown.c.k), been = undo ? old.filter(k => k !== shown.c.k) : [...old, shown.c.k]; store.set('been', been); if (location.hash) history.replaceState(null, '', location.pathname); cur = null; show(); $('been').textContent = undo ? '다녀온 표시를 지웠습니다.' : `다녀온 동네 ${been.length}곳. 지도에 파란 점으로 남고, 다시 권하지 않습니다.`;
};
$('share').onclick = async () => {
  const url = new URL(shown.c.p + (shown.i ? `${shown.i + 1}.html` : ''), location.href).href, title = `오늘 마실은 ${shown.c.k.split('-').pop()}`;
  try { if (navigator.share) await navigator.share({ title, url }); else { await navigator.clipboard.writeText(url); $('share').textContent = '주소를 복사했습니다' } } catch (e) { if (e.name !== 'AbortError') prompt('이 주소를 복사하세요', url) }
};
$('loc').onclick = () => {
  if (!navigator.geolocation) return say('이 브라우저는 위치를 알려 주지 않습니다. 역 이름을 넣어 주세요.', true);
  say('위치를 확인하고 있습니다.');
  navigator.geolocation.getCurrentPosition(p => { here = [p.coords.longitude, p.coords.latitude]; $('o').value = '지금 있는 곳'; redo() }, () => say('위치를 받지 못했습니다. 역 이름을 넣어 주세요.', true), { timeout: 10000 });
};
$('light').onclick = () => light(trip(shown));
$('quick').onclick = () => light(trip(shown), true);
$('trip').querySelector('.btn').onclick = () => light(store.get('trip'));
$('trip').querySelector('.ln').onclick = () => { store.set('trip', null); going() };
$('lamp').onclick = e => { if (!lamp || e.target.closest('a, button')) return; if (!lamp.out) lamp.seen = Date.now() + 4e3; else if (lamp.steps < 10) step(1) };
$('off').onclick = () => $('lamp').close(); $('lamp').onclose = dark;
$('tell').onclick = async () => {
  const text = `${lamp.t.name}에서 이제 일어납니다. ${clock(lamp.t.home)}보다 조금 늦을 것 같아요.`;
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); $('tell').textContent = '글을 복사했습니다' } } catch (e) { if (e.name !== 'AbortError') prompt('이 글을 복사하세요', text) }
};
document.addEventListener('visibilitychange', awake);
addEventListener('hashchange', () => { if (!/^#(zero|wide|fresh|lampday)$/.test(location.hash)) show() });

(async () => {
  // 점심 영업을 11시 반에 시작하는 식당이 많아 그 전이나 밤에 열면 11시 반에 나서는 것으로 둔다
  const now = nowMin(), old = store.get('ret'); live = now >= 690 && now < 1140;
  $('d').value = live ? clock(now) : '11:30';
  setReturn(live && old && old.day === today() && old.ret - now >= 90 ? old.ret : Math.ceil((mins('d') + 180) / 10) * 10);
  if (store.get('from')) $('o').value = store.get('from');
  // 매주 같은 요일의 약속(학원, 진료)은 지난번 그대로 둔다
  const h = (store.get('habit') || {})[new Date().getDay()];
  if (h && h.day !== today() && h.ret - mins('d') >= 90) { if (h.from) $('o').value = h.from; setReturn(h.ret); late = `지난 ${'일월화수목금토'[new Date().getDay()]}요일처럼 ${$('o').value}, ${clock(ret)}까지로 두었습니다. ` }
  // 역 페이지에서 오면 그 역에서 나선다
  const q = new URLSearchParams(location.search).get('from'); if (q) { $('o').value = q; late = '' }
  going(); setInterval(tick, 5000); document.addEventListener('visibilitychange', tick);
  // 날씨는 있으면 쓰고, 늦거나 안 오면 없이 고른다. 정해지기 전에는 예시 동네를 가려 둔다
  say('오늘 날씨를 보고 동네를 고르는 중입니다.');
  const get = (url, opt) => fetch(url, opt).then(r => r.ok ? r.json() : null).catch(() => null);
  const [list, air] = await Promise.all([get(`data.json?${V}`), get('https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.978&hourly=apparent_temperature,precipitation_probability,precipitation,weather_code&timezone=Asia%2FSeoul&forecast_days=3', { signal: AbortSignal.timeout(2500) })]);
  D = list; sky = air && air.hourly;
  if (D) await show(); else document.documentElement.classList.add('off'), say('동네 목록을 불러오지 못해 예시 동네를 보여 드립니다. 새로 고쳐 주세요.', true);
  document.documentElement.classList.remove('wait'); dawn();
})();
