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
// 평가 이유. 가격과 용기는 성분과 무관해서 성분 비교에 쓰지 않는다
const PROS = ['보습', '산뜻함', '진정', '저자극', '흡수력', '발림성', '피부결', '톤 개선', '탄력', '지속력', '향', '가격', '용기'];
const CONS = ['건조함', '번들거림', '끈적임', '무거움', '밀림', '들뜸', '자극', '효과 부족', '향', '가격', '용기'];
const OUTSIDE = ['가격', '용기'];
const outside = l => (l || []).length > 0 && l.every(x => OUTSIDE.includes(x));
// 만족도 -5~+5. 예전 기록(만족 0~10, 불만족 0~10)도 같은 눈금으로 읽는다
const likeOf = i => i.like != null ? Math.max(-5, Math.min(5, +i.like)) : i.good != null && i.bad != null ? Math.round((i.good - i.bad) / 2) : i.good != null ? i.good - 5 : i.bad != null ? -Math.round(i.bad / 2) : null;
const isGood = i => likeOf(i) >= 2 && !isBad(i) && !outside(i.pros);
const dislike = i => isBad(i) || (likeOf(i) <= -2 && !outside(i.cons));
// 산 나라와 다른 나라의 성분표는 실제 제품과 다를 수 있어 추천 기준에서 뺀다
const foreign = i => !!i.ingFrom && i.ingFrom !== i.nat;
const force = i => .6 + .1 * Math.abs(likeOf(i) ?? 4);
// 고른 이유가 어떤 역할의 성분을 반기거나 꺼리는지
const LIKE = { 보습: { 보습: 1, 장벽: .5 }, 산뜻함: { 유분: -1 }, 진정: { 진정: 1 }, 피부결: { '각질·트러블': 1 }, '톤 개선': { 톤: 1 }, 탄력: { 탄력: 1 } };
const HATE = { 건조함: { 보습: 1, 장벽: .5 }, 번들거림: { 유분: -1 }, 끈적임: { 유분: -.5 }, 무거움: { 유분: -1 }, 자극: { '자극 주의': -1, '향 관련': -.5 }, 향: { '향 관련': -1 } };
function taste4roles(items) {
  const o = {}, vote = (m, l) => (l || []).forEach(x => Object.entries(m[x] || {}).forEach(([r, v]) => o[r] = (o[r] || 0) + v * 2));
  items.forEach(i => { vote(LIKE, i.pros); vote(HATE, i.cons); });
  return Object.entries(o).map(([r, v]) => [r, Math.max(-6, Math.min(6, v))]).filter(x => x[1]);
}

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
  const own = items.filter(i => likeOf(i) != null || isBad(i)), key = s => String(s || '').replace(/\s/g, '').toLowerCase();

  // 1. 같은 제품을 이미 써봤는지
  const same = own.find(i => i.id === product.id || (product.name && key(i.name) === key(product.name)));
  if (same && dislike(same)) add(-35, '사용 이력: 불만족');
  else if (same && isGood(same)) add(25, '사용 이력: 만족');

  // 2. 써본 제품과 비슷한 정도
  const near = f => own.filter(i => i !== same && f(i)).map(i => ({ i, l: parse(i.ing) })).filter(x => x.l.length).map(x => ({ ...x, v: sim(list, x.l) })).sort((a, b) => b.v - a.v)[0];
  const g = near(isGood), b = near(dislike);
  if (g && g.v >= .15) add(35 * g.v * force(g.i), `만족 제품 “${g.i.name}”과 성분 유사도 ${Math.round(g.v * 100)}%`);
  if (b && b.v >= .15) add(-40 * b.v * force(b.i), `불만족 제품 “${b.i.name}”과 성분 유사도 ${Math.round(b.v * 100)}%`);

  // 3. 의심 성분
  const s = suspects(items), sus = s.list.filter(x => list.includes(x.n)).slice(0, 3);
  sus.forEach(x => { const i = list.indexOf(x.n); add(-(8 + 14 * weight(i)), `주의 성분 ${at({ n: x.n, i })}: 반응 제품 ${x.b}/${s.B}`); });

  // 4. 피부 타입과 고민
  const hits = roleHits(list, cm), want = {};
  types.forEach(t => Object.entries(SKIN[t] || {}).forEach(([r, v]) => (want[r] ??= []).push([t, v])));
  worries.forEach(t => Object.entries(WORRY[t] || {}).forEach(([r, v]) => (want[r] ??= []).push([t, v])));
  taste4roles(items).forEach(([r, v]) => (want[r] ??= []).push(['내 평가', v]));
  for (const [r, l] of Object.entries(want)) if (hits[r]) {
    const total = clamp(l.reduce((q, x) => q + x[1], 0), -14, 14), strong = Math.min(1, .35 + .65 * hits[r].reduce((q, x) => q + weight(x.i), 0));
    const who = l.filter(x => Math.sign(x[1]) === Math.sign(total)).map(x => x[0]).join('·');
    add(total * strong, `${r} 성분 (${who}): ${hits[r].slice(0, 3).map(at).join(', ')}${hits[r].length > 3 ? ` 외 ${hits[r].length - 3}개` : ''}`);
  }

  // 5. 리뷰 요약. 읽은 리뷰가 적으면 작게, 나와 피부가 같은 사람의 후기는 크게
  const sm = product.summary, cases = sm?.cases || [], read = sm?.read || 0, trust = Math.min(1, Math.sqrt(read / 20));
  if (cases.length) {
    let sum = 0; const got = { good: [], bad: [] };
    cases.forEach(c => {
      const m = (c.skin || []).filter(x => mine.includes(x)), n = Math.min(c.n || 1, 5), bad = c.effect === 'bad';
      const p = (bad ? -(m.length ? 12 : 4) : (m.length ? 8 : 3)) * trust * (.8 + .2 * n);
      sum += p; got[bad ? 'bad' : 'good'].push({ p, t: `${m.length ? `${m.join('·')}` : '기타 피부'} ${c.what}` });
    });
    const k = Math.abs(sum) > 18 ? 18 / Math.abs(sum) : 1, uniq = l => [...new Set(l.map(x => x.t))].join(' / ');
    if (got.bad.length) add(got.bad.reduce((q, x) => q + x.p, 0) * k, `부정 리뷰 (${read}건): ${uniq(got.bad)}`);
    if (got.good.length) add(got.good.reduce((q, x) => q + x.p, 0) * k, `긍정 리뷰 (${read}건): ${uniq(got.good)}`);
  }

  // 결론. 피하는 성분은 다른 점수가 아무리 좋아도 못 뒤집는다
  let score = clamp(50 + rows.reduce((q, x) => q + x.p, 0), 0, 100); const limits = [];
  const no = (prof.avoid || []).map(a => [a.name, hit(a.name, list)]).filter(x => x[1].length);
  no.forEach(([a, h]) => limits.push(`제외 성분 “${a}”: ${h.map(n => at({ n, i: list.indexOf(n) })).join(', ')} · 최대 20점`));
  if (no.length) score = Math.min(score, 20);
  else if (sus.length && score > 60) { score = 60; limits.push('주의 성분 포함 · 최대 60점'); }
  const seen = own.filter(i => (isGood(i) || dislike(i)) && parse(i.ing).length).length;
  const evidence = { records: seen, skin: mine.length, reviews: cases.length ? read : 0 };
  const blind = !no.length && !rows.length && !seen && !mine.length && !cases.length;
  const [k, t] = no.length || score <= 25 ? ['no', '맞지 않음'] : blind ? ['unknown', '정보 부족'] : score <= 40 ? ['care', '주의'] : score < 65 ? ['mid', '무난함'] : ['yes', '잘 맞음'];
  return { k, t, score: blind ? null : score, rows: rows.sort((a, b) => Math.abs(b.p) - Math.abs(a.p)), limits, evidence, hits, n: list.length, unknown: list.filter(x => !known(x, cm)) };
}

// 연고류 성분도 기준에 넣지만, 찾을 종류(cats)에서는 뺀다. 추천은 화장품만 한다.
// 비슷한 제품을 찾을 때 쓸 취향: 좋았던 제품(없으면 쓰고 있는 제품)에서 특징이 되는 성분
function taste(items, custom) {
  const cm = customMap(custom), has = items.filter(i => !foreign(i) && parse(i.ing).length), good = has.filter(isGood);
  const from = good.length ? good : has.filter(i => i.status === 'using' && !dislike(i)), sc = new Map();
  const skip = new Set(suspects(items).list.map(x => x.n));
  from.forEach(i => parse(i.ing).forEach((x, k) => {
    if (BASE.has(x) || skip.has(x)) return;
    const r = rolesOf(x, cm); if (!r.length && D.neutral.some(w => x.includes(w))) return;
    if (r.includes('향 관련') || r.includes('자극 주의')) return;
    sc.set(x, (sc.get(x) || 0) + (r.length ? 1 : .4) * (.4 + weight(k)));
  }));
  return { liked: good.length > 0, from: from.map(i => i.name), keys: [...sc].sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]), cats: [...new Set(from.map(i => i.cat).filter(c => c && c !== 'oint'))] };
}

// 육각형 항목 후보. 프로필에 따라 중요한 6개를 고른다. 뒤의 세 개는 해당 성분이 적을수록 높다
const POOL = { 보습: ['보습'], 진정: ['진정'], 순함: null, '잡티/미백': ['톤'], '트러블·각질': ['각질·트러블'], 주름개선: ['탄력'], 피부장벽: ['장벽'], 모공: ['각질·트러블', '톤'], 산뜻함: null, 무향: null };
const LESS = { 순함: { '자극 주의': [.2, .4], '향 관련': [.1, .25] }, 산뜻함: { 유분: [.2, .5] }, 무향: { '향 관련': [.4, .5] } };
const CARE = {
  건성: { 보습: 3, 피부장벽: 3, 순함: 1 }, 지성: { 산뜻함: 3, '트러블·각질': 2, 모공: 2, 보습: 1 }, 복합성: { 보습: 2, 산뜻함: 2, 모공: 1, 진정: 1 }, 중성: { 보습: 2, 순함: 1 },
  민감성: { 진정: 3, 순함: 3, 피부장벽: 2, 무향: 2 }, '수분부족 지성': { 보습: 3, 산뜻함: 2, 피부장벽: 2, 모공: 1 },
  건조함: { 보습: 3, 피부장벽: 2 }, 트러블: { '트러블·각질': 4, 진정: 2, 산뜻함: 1 }, 붉은기: { 진정: 4, 순함: 2, 피부장벽: 1 }, 모공: { 모공: 4, 산뜻함: 1 }, 잡티: { '잡티/미백': 4 }, 주름: { 주름개선: 4, 보습: 1 }, 각질: { '트러블·각질': 3, 보습: 2 },
};
function care(prof) {
  const o = {}; Object.keys(POOL).forEach((a, i) => o[a] = .9 - i * .09);
  [...(prof?.types || []), ...(prof?.worries || [])].forEach(t => Object.entries(CARE[t] || {}).forEach(([a, v]) => o[a] += v));
  return o;
}
const axesOf = prof => Object.entries(care(prof)).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
const needs = prof => Object.fromEntries(Object.entries(care(prof)).map(([a, v]) => [a, clamp(.2 + v / 6, .2, 1)]));
function powers(ing, custom) {
  const list = parse(ing); if (!list.length) return null;
  const h = roleHits(list, customMap(custom)), o = {};
  for (const [a, rs] of Object.entries(POOL)) {
    if (rs) { const l = new Map(rs.flatMap(r => h[r] || []).map(x => [x.n, x])); o[a] = l.size ? Math.min(1, .3 + .7 * [...l.values()].reduce((q, x) => q + weight(x.i), 0)) : .06; }
    else o[a] = clamp(1 - Object.entries(LESS[a]).reduce((q, [r, [b, k]]) => q + (h[r] || []).reduce((s, x) => s + b + k * weight(x.i), 0), 0), .06, 1);
  }
  return o;
}
const strong = (o, a) => !!o && o[a] >= (LESS[a] ? .85 : .5);

// ---- 맞춤 추천 세 갈래: like 선호 성분, goal 효능·성분 지정, gap 성분 보완
// 후보를 찾을 때 검색에 쓰는 효능별 대표 성분
const REP = { 보습: ['소듐하이알루로네이트', '판테놀', '스쿠알란'], 진정: ['병풀추출물', '마데카소사이드', '알란토인'], '잡티/미백': ['나이아신아마이드', '트라넥사믹애씨드', '알부틴', '아스코빅애씨드'], '트러블·각질': ['살리실릭애씨드', '티트리잎오일', '아젤라익애씨드'], 주름개선: ['레티놀', '펩타이드', '아데노신'], 피부장벽: ['세라마이드엔피', '콜레스테롤', '피토스핑고신'], 모공: ['살리실릭애씨드', '나이아신아마이드', '징크피씨에이'] };
const ACTIVES = { 나이아신아마이드: ['나이아신아마이드'], '비타민 C': ['아스코빅', '아스코빌'], 트라넥사믹애씨드: ['트라넥사믹'], 알부틴: ['알부틴'], 레티노이드: ['레티놀', '레티날', '레티닐', '레틴'], 펩타이드: ['펩타이드'], 아데노신: ['아데노신'], 히알루론산: ['하이알루로', '히알루론'], 세라마이드: ['세라마이드'], 판테놀: ['판테놀'], 병풀: ['병풀', '마데카', '아시아티'], 'AHA·BHA': ['살리실릭', '글라이콜릭', '락틱', '만델릭'], 아젤라익애씨드: ['아젤라익'], 티트리: ['티트리'] };
const uniq = l => [...new Set(l)];
const avoided = (prof, words) => (prof?.avoid || []).some(a => { const n = norm(a.name); return n && words.some(w => n.includes(w) || (n.length > 1 && w.includes(n))); });
const names4 = (hits, a) => uniq((POOL[a] || []).flatMap(r => hits[r] || []).sort((x, y) => x.i - y.i).map(x => x.n)).slice(0, 3);

// 무엇을 기준으로 찾을지 정한다. 정보가 모자라면 need에 무엇이 필요한지 담는다
function plan(kind, ctx, o = {}) {
  const items = ctx.items || [], prof = ctx.prof || {}, t = taste(items, ctx.custom), ok = l => uniq(l).filter(x => !avoided(prof, [x]));
  if (kind === 'like') return t.liked && t.keys.length ? { kind, keys: ok(t.keys), sub: [], from: t.from } : { kind, need: 'liked' };
  if (kind === 'goal') {
    const axes = (o.axes || []).filter(a => REP[a]), ings = (o.ings || []).filter(x => ACTIVES[x] && !avoided(prof, ACTIVES[x]));
    if (!axes.length && !ings.length) return { kind, need: 'goal' };
    const keys = ok([...ings, ...axes.flatMap(a => REP[a])]);
    return { kind, axes, ings, keys, sub: ok(t.keys).filter(x => !keys.includes(x)).slice(0, 6) };
  }
  if (!(prof.types || []).length) return { kind, need: 'survey' };
  // 씻어내는 제품은 성분이 남지 않아 비교에서 뺀다
  const own = items.filter(i => i.status !== 'done' && i.status !== 'stop' && i.cat !== 'clean').map(i => ({ i, v: powers(i.ing, ctx.custom) })), has = own.filter(x => x.v);
  if (!has.length) return { kind, need: 'items' };
  const c = care(prof), n = needs(prof);
  const rows = axesOf(prof).filter(a => REP[a] && c[a] >= 1).map(a => ({ a, need: n[a], have: Math.max(...has.map(x => x.v[a])), by: has.filter(x => strong(x.v, a)).map(x => x.i.name) }));
  const axes = rows.filter(x => !x.by.length).sort((x, y) => (y.need - y.have) - (x.need - x.have)).slice(0, 3).map(x => x.a), base = { kind, rows, blank: own.length - has.length, axes, ings: [] };
  if (!axes.length) return { ...base, need: 'none' };
  const keys = ok(axes.flatMap(a => REP[a]));
  return { ...base, keys, sub: ok(t.keys).filter(x => !keys.includes(x)).slice(0, 6) };
}

// 찾은 제품의 실제 전성분으로 다시 확인한다. skip이면 추천하지 않는 이유, 아니면 순위 점수와 추천 이유
function rate(p, product, ctx) {
  const j = judge(product, ctx); if (!j) return { skip: '전성분 없음' };
  const items = ctx.items || [], prof = ctx.prof || {}, list = parse(product.ing);
  if (j.k === 'no') return { skip: j.limits.length ? '제외 성분 포함' : '적합도 낮음' };
  const sus = suspects(items).list.find(x => list.includes(x.n)); if (sus) return { skip: `주의 성분 포함: ${sus.n}` };
  const base = (j.score ?? 50) * .3;
  if (p.kind === 'like') {
    const near = items.filter(i => isGood(i) && !foreign(i) && parse(i.ing).length).map(i => ({ n: i.name, v: sim(list, parse(i.ing)) })).sort((a, b) => b.v - a.v)[0], both = p.keys.filter(k => list.includes(k));
    if ((near?.v || 0) < .12 && both.length < 2) return { skip: '성분 유사도 낮음' };
    return { score: (near?.v || 0) * 100 + both.length * 4 + base, why: [near && near.v >= .05 && `“${near.n}”과 성분 유사도 ${Math.round(near.v * 100)}%`, both.length && `공통 성분: ${both.slice(0, 4).join(', ')}`].filter(Boolean).join(' · ') };
  }
  const v = powers(product.ing, ctx.custom), axes = p.axes.filter(a => strong(v, a)), ings = p.ings.map(x => [x, list.filter(q => ACTIVES[x].some(w => q.includes(w)))]).filter(x => x[1].length);
  if (p.axes.length && !axes.length) return { skip: p.kind === 'gap' ? '보완 성분 부족' : '선택 효능 성분 부족' };
  if (p.ings.length && !ings.length) return { skip: '선택 성분 없음' };
  if ((prof.types || []).includes('민감성')) { const h = (j.hits['자극 주의'] || [])[0]; if (h) return { skip: `자극 우려 성분 포함: ${h.n}` }; }
  if (j.k === 'care') return { skip: '적합도 낮음' };
  if ((j.evidence.skin || j.evidence.records) && !j.rows.some(x => x.p > 0)) return { skip: '피부에 맞는 성분 부족' };
  const want = p.axes.length + p.ings.length;
  return { score: (axes.length + ings.length) / want * 60 + axes.reduce((q, a) => q + v[a] * 8, 0) + base, why: [...axes.map(a => `${a}: ${names4(j.hits, a).join(', ')}`), ...ings.filter(x => !axes.some(a => names4(j.hits, a).includes(x[1][0]))).map(x => `${x[0]} 함유`)].join(' · ') };
}

globalThis.Cosmetic = { plan, rate, REP, ACTIVES, avoided,  axesOf, powers, strong, needs, PROS, CONS, score: likeOf, taste, REACT, ROLES, TYPES: Object.keys(SKIN), WORRIES: Object.keys(WORRY), norm, parse, weight, customMap, rolesOf, known, roleHits, isBad, isGood, dislike, foreign, suspects, hit, sim, judge };
})();
