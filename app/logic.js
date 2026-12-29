// 화면과 저장소를 모르는 순수 계산. 가중치를 바꾸면 test/logic.test.js 도 함께 확인한다.
(() => {
const D = globalThis.COS_DICT;
const BASE = new Set(D.base), ROLES = Object.keys(D.roles);
const REACT = ['좁쌀', '따가움', '붉어짐', '가려움', '당김'];

// 피부 타입과 고민이 각 역할을 얼마나 반기는지(+), 꺼리는지(-). 경험적으로 잡은 값이라 써보며 조정한다.
const SKIN = {
  건성: { 보습: 6, 장벽: 8, '자극 주의': -6 },
  지성: { '각질·트러블': 5, 보습: 2, 유분: -8 },
  복합성: { 보습: 4, 유분: -4 },
  중성: { 보습: 3 },
  민감성: { 진정: 7, 장벽: 6, '향 관련': -8, '자극 주의': -10, '각질·트러블': -4 },
  '수분부족 지성': { 보습: 8, 장벽: 4, 유분: -6 },
};
const WORRY = {
  건조함: { 보습: 7, 장벽: 7 },
  트러블: { '각질·트러블': 7, 진정: 4, 유분: -6 },
  붉은기: { 진정: 8, '자극 주의': -7, '향 관련': -4 },
  모공: { '각질·트러블': 6, 톤: 3 },
  잡티: { 톤: 9 },
  주름: { 탄력: 9 },
  각질: { 보습: 5, '각질·트러블': 5 },
};

const norm = s => {
  const k = s.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[\d.,]+\s*(%|ppm|ppb)/g, '').replace(/[\s.*]+/g, '');
  return Object.hasOwn(D.alias, k) ? D.alias[k] : k;
};
// "1,2-헥산다이올"의 쉼표는 구분자가 아니다. 돌려주는 순서가 곧 성분표 순서다.
const parse = t => {
  t = String(t || '').replace(/(\d),(\d)/g, '$1\u0001$2');
  t = /[,;、]/.test(t) ? t.replace(/\n/g, ' ') : t.replace(/\n/g, ',');
  return [...new Set(t.split(/[,;、·]/).map(x => norm(x.replace(/\u0001/g, ','))).filter(x => x && x.length < 80))];
};

// 앞쪽 성분일수록 크게: 1번째 1.0, 6번째 0.63, 11번째 0.45, 26번째 0.25
const weight = i => 1 / (1 + i * 0.12);

// custom: DB에서 온 [{n:이름, r:[역할]}]
const customMap = c => new Map((c || []).map(x => [x.n, (x.r || []).filter(r => ROLES.includes(r))]));
const rolesOf = (x, cm) => cm?.has(x) ? cm.get(x) : D.exact[x] || ROLES.filter(r => D.roles[r].some(w => x.includes(w)));
const known = (x, cm) => !!cm?.has(x) || BASE.has(x) || rolesOf(x, cm).length > 0 || D.neutral.some(w => x.includes(w));
const roleHits = (list, cm) => {
  const o = {};
  list.forEach((x, i) => rolesOf(x, cm).forEach(r => (o[r] ??= []).push({ n: x, i })));
  return o;
};

const isBad = i => (i.tags || []).some(t => REACT.includes(t));
const isGood = i => i.good >= 7 && !(i.bad > 3) && !isBad(i);
const dislike = i => isBad(i) || i.bad >= 7;

// 피부 반응이 있던 제품에 자주, 앞쪽에 있고 잘 맞은 제품에는 드문 성분
function suspects(items) {
  const L = items.map(i => ({ i, l: parse(i.ing) })).filter(x => x.l.length);
  const B = L.filter(x => isBad(x.i)).map(x => x.l), G = L.filter(x => isGood(x.i)).map(x => x.l), out = [];
  if (B.length >= 2 && G.length >= 2) for (const n of new Set(B.flat())) {
    const inB = B.filter(x => x.includes(n)), b = inB.length, g = G.filter(x => x.includes(n)).length;
    const lift = ((b + .5) / (B.length + 1)) / ((g + .5) / (G.length + 1));
    if (b >= 2 && lift >= 2) out.push({ n, b, g, lift, w: inB.reduce((s, x) => s + weight(x.indexOf(n)), 0) / b });
  }
  out.sort((x, y) => y.lift * (.5 + y.w) - x.lift * (.5 + x.w));
  return { list: out.slice(0, 8), B: B.length, G: G.length };
}

const hit = (avoid, list) => {
  const a = norm(avoid);
  return list.filter(x => x === a || (a === '에탄올' ? x === '변성알코올' : a.length > 1 && x.includes(a)));
};

// 순서까지 본 겹침 정도 0~1
function sim(a, b) {
  const m = l => new Map(l.map((x, i) => [x, weight(i)]).filter(x => !BASE.has(x[0])));
  const A = m(a), B = m(b); let lo = 0, hi = 0;
  for (const x of new Set([...A.keys(), ...B.keys()])) { const p = A.get(x) || 0, q = B.get(x) || 0; lo += Math.min(p, q); hi += Math.max(p, q); }
  return hi ? lo / hi : 0;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const at = x => `${x.n}(${x.i + 1}번째)`;

// product: {id, name, ing, summary}, ctx: {items, prof, custom}
function judge(product, ctx) {
  const items = ctx.items || [], prof = ctx.prof || {}, cm = customMap(ctx.custom), list = parse(product.ing);
  if (!list.length) return null;
  const rows = [], add = (p, t) => { p = Math.round(p); if (p) rows.push({ p, t }); };
  const types = prof.types || [], worries = prof.worries || [], mine = [...types, ...worries];
  const own = items.filter(i => i.good != null || i.bad != null || isBad(i)), key = s => String(s || '').replace(/\s/g, '').toLowerCase();

  // 1. 같은 제품을 이미 써봤는지
  const same = own.find(i => i.id === product.id || (product.name && key(i.name) === key(product.name)));
  if (same && dislike(same)) add(-35, '이미 써봤고 안 맞았던 제품이에요');
  else if (same && isGood(same)) add(25, '이미 써봤고 잘 맞았던 제품이에요');

  // 2. 써본 제품과 비슷한 정도
  const near = f => own.filter(i => i !== same && f(i)).map(i => ({ i, l: parse(i.ing) })).filter(x => x.l.length).map(x => ({ ...x, v: sim(list, x.l) })).sort((a, b) => b.v - a.v)[0];
  const g = near(isGood), b = near(dislike);
  if (g && g.v >= .15) add(35 * g.v, `잘 맞았던 “${g.i.name}”와 성분이 ${Math.round(g.v * 100)}% 겹쳐요`);
  if (b && b.v >= .15) add(-40 * b.v, `안 맞았던 “${b.i.name}”와 성분이 ${Math.round(b.v * 100)}% 겹쳐요`);

  // 3. 의심 성분
  const s = suspects(items), sus = s.list.filter(x => list.includes(x.n)).slice(0, 3);
  sus.forEach(x => { const i = list.indexOf(x.n); add(-(8 + 14 * weight(i)), `의심 성분 ${at({ n: x.n, i })}: 반응이 있던 제품 ${s.B}개 중 ${x.b}개에 있었어요`); });

  // 4. 피부 타입과 고민
  const hits = roleHits(list, cm), want = {};
  types.forEach(t => Object.entries(SKIN[t] || {}).forEach(([r, v]) => (want[r] ??= []).push([t, v])));
  worries.forEach(t => Object.entries(WORRY[t] || {}).forEach(([r, v]) => (want[r] ??= []).push([t, v])));
  for (const [r, l] of Object.entries(want)) if (hits[r]) {
    const total = clamp(l.reduce((q, x) => q + x[1], 0), -14, 14), strong = Math.min(1, .35 + .65 * hits[r].reduce((q, x) => q + weight(x.i), 0));
    const who = l.filter(x => Math.sign(x[1]) === Math.sign(total)).map(x => x[0]).join('·');
    add(total * strong, `${who} 기준, ${r} 성분: ${hits[r].slice(0, 3).map(at).join(', ')}${hits[r].length > 3 ? ` 외 ${hits[r].length - 3}개` : ''}`);
  }

  // 5. 리뷰 요약. 읽은 리뷰가 적으면 작게, 나와 피부가 같은 사람의 후기는 크게
  const sm = product.summary, cases = sm?.cases || [], read = sm?.read || 0, trust = Math.min(1, Math.sqrt(read / 20));
  if (cases.length) {
    let sum = 0; const got = { good: [], bad: [] };
    cases.forEach(c => {
      const m = (c.skin || []).filter(x => mine.includes(x)), n = Math.min(c.n || 1, 5), bad = c.effect === 'bad';
      const p = (bad ? -(m.length ? 12 : 4) : (m.length ? 8 : 3)) * trust * (.8 + .2 * n);
      sum += p; got[bad ? 'bad' : 'good'].push({ p, t: `${m.length ? `나와 같은 ${m.join('·')}` : '다른 피부'}: ${c.what}` });
    });
    const k = Math.abs(sum) > 18 ? 18 / Math.abs(sum) : 1, uniq = l => [...new Set(l.map(x => x.t))].join(' / ');
    if (got.bad.length) add(got.bad.reduce((q, x) => q + x.p, 0) * k, `안 좋았던 후기, ${uniq(got.bad)} (리뷰 ${read}개 요약)`);
    if (got.good.length) add(got.good.reduce((q, x) => q + x.p, 0) * k, `좋았던 후기, ${uniq(got.good)} (리뷰 ${read}개 요약)`);
  }

  // 결론. 피하는 성분은 다른 점수가 아무리 좋아도 못 뒤집는다
  let score = clamp(50 + rows.reduce((q, x) => q + x.p, 0), 0, 100); const limits = [];
  const no = (prof.avoid || []).map(a => [a.name, hit(a.name, list)]).filter(x => x[1].length);
  no.forEach(([a, h]) => limits.push(`피하는 성분 “${a}”: ${h.map(n => at({ n, i: list.indexOf(n) })).join(', ')}. 그래서 20점을 넘지 못해요`));
  if (no.length) score = Math.min(score, 20);
  else if (sus.length && score > 60) { score = 60; limits.push('의심 성분이 있어서 60점을 넘지 못해요'); }
  const seen = own.filter(i => (isGood(i) || dislike(i)) && parse(i.ing).length).length;
  const evidence = { records: seen, skin: mine.length, reviews: cases.length ? read : 0 };
  const blind = !no.length && !rows.length && !seen && !mine.length && !cases.length;
  const [k, t] = no.length || score <= 25 ? ['no', '피하는 게 좋겠어요'] : blind ? ['unknown', '아직 판단하기 일러요'] : score <= 40 ? ['care', '조심해서 써보세요'] : score < 65 ? ['mid', '무난해 보여요'] : ['yes', '잘 맞을 것 같아요'];
  return { k, t, score: blind ? null : score, rows: rows.sort((a, b) => Math.abs(b.p) - Math.abs(a.p)), limits, evidence, hits, n: list.length, unknown: list.filter(x => !known(x, cm)) };
}

// 비슷한 제품을 찾을 때 쓸 취향: 좋았던 제품(없으면 쓰고 있는 제품)에서 특징이 되는 성분
function taste(items, custom) {
  const cm = customMap(custom), has = items.filter(i => parse(i.ing).length), good = has.filter(isGood);
  const from = good.length ? good : has.filter(i => i.status === 'using' && !dislike(i)), sc = new Map();
  const skip = new Set(suspects(items).list.map(x => x.n));
  from.forEach(i => parse(i.ing).forEach((x, k) => {
    if (BASE.has(x) || skip.has(x)) return;
    const r = rolesOf(x, cm); if (!r.length && D.neutral.some(w => x.includes(w))) return;
    if (r.includes('향 관련') || r.includes('자극 주의')) return;
    sc.set(x, (sc.get(x) || 0) + (r.length ? 1 : .4) * (.4 + weight(k)));
  }));
  return { liked: good.length > 0, from: from.map(i => i.name), keys: [...sc].sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]), cats: [...new Set(from.map(i => i.cat).filter(Boolean))] };
}

globalThis.Cosmetic = { taste, REACT, ROLES, TYPES: Object.keys(SKIN), WORRIES: Object.keys(WORRY), norm, parse, weight, customMap, rolesOf, known, roleHits, isBad, isGood, dislike, suspects, hit, sim, judge };
})();
