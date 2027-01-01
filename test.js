// 빌드한 뒤 node test.js :: 화면의 계산이 만들어진 페이지와 같은지, 걸음을 제대로 세는지 본다
const fs = require('fs'), assert = require('assert');
const src = fs.readFileSync('web/app.js', 'utf8'), D = JSON.parse(fs.readFileSync('site/data.json'));
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert(i >= 0 && j > i, `app.js에서 ${a}를 찾지 못함`); return src.slice(i, j) };

// 역마다: 3시간이면 몇 곳, 커피만 2시간이면 몇 곳
const plans = coffee => new Function('D', 'coffee', `${cut('const dist', 'const hash')} let reached = {}; ${cut('function subway', '// 나서서 돌아올')} return plans`)(D, coffee);
const full = plans(false), cafe = plans(true); let pages = 0;
for (const [name, p] of Object.entries(D.stations)) {
  if (!D.net.names.includes(name)) continue;
  const count = (f, limit) => D.courses.filter(c => f(c, { name, p }, limit).length).length, file = `site/from/${name}/index.html`;
  if (!fs.existsSync(file)) { assert.equal(count(full, 180), 0, `${name} 페이지가 없음`); continue }
  const html = fs.readFileSync(file, 'utf8'); pages++;
  assert.equal(count(full, 180), +html.match(/3시간이면 (\d+)곳/)[1], `${name} 3시간`);
  assert.equal(count(cafe, 120), +html.match(/2시간에 (\d+)곳/)[1], `${name} 커피만 2시간`);
}

// 걸음: 센서가 1초에 20, 60, 100번 알려 주는 폰에서 10초 동안
let now = 0, seed = 1; const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;
function steps(hz, signal, sec = 10, sum) {
  const lamp = { out: true, steps: 0, ready: true, last: 0, buzz: 0, mean: 9.8, felt: 0 }; let n = 0; now = 1e6;
  const moved = new Function('lamp', 'step', 'Date', cut('function moved(e)', 'function dark()') + 'return moved')(lamp, () => { n++; if (sum) lamp.steps++ }, { now: () => now });
  for (let i = 0; i < sec * hz; i++) { now += 1000 / hz; const g = signal(i / hz) + noise() * .4; moved({ accelerationIncludingGravity: { x: 0, y: g * .6, z: g * .8 } }) }
  return sum ? lamp.steps : n;
}
const walk = (size, pace) => t => 9.8 + size * (Math.sin(2 * Math.PI * pace * t) + .35 * Math.sin(4 * Math.PI * pace * t + .8));
for (const hz of [20, 60, 100]) {
  for (const pace of [1.5, 1.9, 2.3]) for (const size of [1.5, 3, 5]) { const n = steps(hz, walk(size, pace)); assert(Math.abs(n - pace * 10) <= 2, `${hz}Hz 초당 ${pace}걸음: ${n}`); assert.equal(steps(hz, walk(size, pace), 10, true), 10, '10초 걸으면 멈춘다') }
  assert.equal(steps(hz, () => 9.8), 0, '탁자에 놓으면 세지 않는다');
  const most = steps(hz, t => 9.8 + (t > 1 && t % 5 < .04 ? 4 : 0), 60, true); assert(most < 5, `컵을 놓는 충격이 쌓이지 않는다: ${most}`);
}
console.log(`통과 :: 역 ${pages}쪽, 걸음 27가지`);
