// 실행: node --test
const test = require('node:test'), assert = require('node:assert/strict');
const { toIngredientRows, estimateIngredients, recommendProducts } = require('./ingredient-recommend.js');

const G = '정제수, 글리세린, 판테놀, 병풀추출물, 카보머', B = '정제수, 글리세린, 코코넛오일, 향료', N = '정제수, 글리세린, 카보머';
const reviews = Array.from({ length: 10 }, (_, i) => i < 6 ? { productId: i, ingredients: G, satisfaction: 4, goodPoints: ['진정'] } : i < 9 ? { productId: i, ingredients: B, satisfaction: 1, badPoints: ['향'] } : { productId: i, ingredients: N, satisfaction: 3 });
const est = (l, priors) => estimateIngredients({ reviews: l, rows: l.filter(Boolean).flatMap(toIngredientRows), priors });
const row = (ing, name, amounts) => toIngredientRows({ productId: 'x', ingredients: ing, amounts }).find(x => x.ingredient === name);
const P = (productId, ingredients, o = {}) => ({ productId, name: productId, brand: 'A', category: '토너', ingredients, ...o });
const run = (list, o = {}) => {
  const r = recommendProducts({ products: list, rows: list.flatMap(toIngredientRows), goodIngredients: ['판테놀'], badIngredients: ['향료', '코코넛오일'], today: '2026-12-31', ...o });
  return { groups: r.categories, excluded: r.excluded };
};
const ids = r => r.groups[0].picks.map(x => x.productId);
const one = (ing, o, p) => { const r = run([P('x', ing, p)], o); return r.groups[0]?.picks[0] || r.excluded[0].reason; };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('성분 표: 순서, 함량, 같은 성분의 다른 이름', () => {
  assert.deepEqual(toIngredientRows({ productId: 1, ingredients: '정제수, 스쿠알란(150,000ppm), Panthenol 5%, 1,2-헥산다이올' }).map(x => [x.ingredient, x.rank, x.percent]), [['정제수', 1, null], ['스쿠알란', 2, 15], ['판테놀', 3, 5], ['1,2-헥산다이올', 4, null]]);
  assert.equal(row('정제수, 판테놀', '판테놀', { 덱스판테놀: 2 }).percent, 2);
  assert.equal(row('정제수, 판테놀(500%)', '판테놀').percent, null);
  assert.deepEqual(toIngredientRows({ productId: 1 }), []);
});
test('성분 표: 실제 함량이 순서보다 우선하고, 1% 이하 구간은 순서를 보지 않는다', () => {
  close(row('정제수, 판테놀(5%)', '판테놀').influence, .4 + .3 * Math.log10(5)); close(row('정제수, 글리세린, 판테놀', '판테놀').influence, 1 / 1.24);
  close(row('정제수, 카보머, 판테놀', '판테놀').influence, .25); close(row('정제수, 카보머, 알란토인, 판테놀', '판테놀').influence, .25);
  const ten = '가나,다라,마바,사아,자차,카타,파하,거너,더러,'; assert.equal(row(ten + '판테놀', '판테놀').low, false); assert.equal(row(ten + '하나,판테놀', '판테놀').low, true);
  assert.deepEqual(['1%', '1.1%'].map(p => row(`정제수, 향료(${p})`, '향료').low), [true, false]);
});
test('성분 추정: 좋은·싫은 성분 후보와 근거', () => {
  const r = est(reviews);
  assert.deepEqual(r.goodIngredients.map(x => [x.name, x.reviews, x.evidence]), [['판테놀', 6, '충분'], ['병풀추출물', 6, '충분']]);
  assert.deepEqual(r.badIngredients.map(x => [x.name, x.reviews, x.reaction]), [['향료', 3, false], ['코코넛오일', 3, false]]);
  assert.ok(est(reviews.map(x => x.satisfaction === 1 ? { ...x, badPoints: ['트러블'] } : x)).badIngredients.every(x => x.reaction));
});
test('성분 추정: 후하게 주는 사람도 본인 평균과 비교하고, 차이가 없으면 후보를 내지 않는다', () => {
  assert.deepEqual([5, 3, 1].map(s => { const r = est(reviews.map(x => ({ ...x, satisfaction: s, goodPoints: [], badPoints: [] }))); return r.goodIngredients.length + r.badIngredients.length; }), [0, 0, 0]);
  assert.deepEqual(est(reviews.map(x => ({ ...x, satisfaction: x.satisfaction === 1 ? 3 : 5, badPoints: [] }))).badIngredients.map(x => x.name).sort(), ['코코넛오일', '향료']);
});
test('성분 추정: 리뷰가 늘수록 확률이 분명해지고, 3개부터 시작한다', () => {
  const pick = n => est([...reviews.slice(0, n), ...reviews.slice(6, 6 + Math.ceil(n / 2))]).goodIngredients.find(x => x.name === '판테놀')?.probability || 0;
  assert.ok(pick(2) < pick(4) && pick(4) < pick(6));
  assert.deepEqual([2, 3].map(n => est(reviews.slice(0, n))).map(r => [r.ready, r.needed]), [[false, 1], [true, 0]]);
});
test('성분 추정: 비슷한 고객의 사전값과 좋았던 점을 반영한다', () => {
  const l = [...reviews.slice(0, 3), ...reviews.slice(6, 8)].map(x => ({ ...x, goodPoints: [] })), p = pr => est(l, pr).goodIngredients.find(x => x.name === '판테놀').probability;
  assert.ok(p({ average: .6, ingredients: { 판테놀: .9 } }) > p()); close(p({ average: .6, ingredients: {} }), p());
  const s = g => est(reviews.map(x => ({ ...x, goodPoints: g }))).goodIngredients[0].probability; assert.ok(s(['진정']) > s([])); close(s(['발림성', '향', '순함', '산뜻함', '흡수력']), s([]));
});
test('성분 추정: 빠진 정보와 중복 리뷰를 처리한다', () => {
  const r = est([...reviews, { productId: 'a', satisfaction: 4 }, null, { productId: 'b', ingredients: G, satisfaction: '4' }]); assert.deepEqual([r.reviews, r.skipped], [10, 2]);
  assert.equal(estimateIngredients({ reviews: [...reviews, { productId: 0, satisfaction: 1 }], rows: reviews.flatMap(toIngredientRows) }).reviews, 10);
  assert.throws(() => estimateIngredients({}), TypeError);
});
test('필터: 싫은 성분은 1개이고 영향이 작을 때만 남기고 감점한다', () => {
  const r = one('정제수, 판테놀, 카보머, 향료'); assert.deepEqual(r.caution, [{ name: '향료', rank: 4, percent: null }]); close(r.score, .7 / 1.12);
  assert.match(one('정제수, 판테놀, 향료, 카보머'), /싫은 성분 많음/); assert.equal(one('정제수, 향료(1%), 판테놀').caution.length, 1); assert.match(one('정제수, 판테놀, 카보머, 향료(1.1%)'), /싫은 성분 많음/);
  assert.match(one('정제수, 판테놀, 카보머, 향료, 코코넛오일(0.01%)'), /싫은 성분 2개/);
  assert.match(one('판테놀, 카보머, 향료(0.001%)', { badIngredients: [{ name: '향료', reaction: true }] }), /피부 반응/);
});
test('필터: 판매 중이 아니거나, 이미 샀거나, 추천 성분이 없는 상품을 뺀다', () => {
  const r = run([P('off', '판테놀', { onSale: false }), P('had', '판테놀'), P('none', '정제수')], { purchases: [{ productId: 'had', brand: 'A', date: '2020-01-01' }] });
  assert.deepEqual(r.excluded.map(x => x.reason), ['판매 중 아님', '이미 구매한 상품', '좋은 성분 없음']); assert.deepEqual(r.groups, []);
});
test('점수: 카테고리마다 순위를 따로 내고, 원하는 카테고리만 받을 수 있다', () => {
  const list = [P('t1', '정제수, 판테놀'), P('t2', '판테놀'), P('a1', '정제수, 글리세린, 판테놀', { category: '앰플' }), P('u', '판테놀', { category: undefined })];
  const f = r => r.groups.map(g => [g.category, g.candidates, g.picks.map(x => x.productId)]);
  assert.deepEqual(f(run(list)), [['토너', 2, ['t2', 't1']], ['앰플', 1, ['a1']], ['미분류', 1, ['u']]]);
  assert.deepEqual(f(run(list, { n: 1, categories: ['크림', '토너'] })), [['크림', 0, []], ['토너', 2, ['t2']]]);
});
test('점수: 브랜드 가점은 2번 이상 사고 만족도가 낮지 않을 때만, 최대 10%', () => {
  const buy = (n, satisfaction, date = '2026-06-01') => Array.from({ length: n }, (_, i) => ({ productId: 'b' + i, brand: 'A', date, satisfaction }));
  assert.deepEqual([buy(1, 5), buy(2, 5), buy(9, 5), buy(2), buy(3, 3), buy(3, 2), buy(3, 5, '2025-12-31'), buy(3, 5, '2026-01-01')].map(p => one('정제수, 판테놀', { purchases: p }).brandBonus), [0, .05, .1, .05, .1, 0, 0, .1]);
  assert.deepEqual(ids(run([P('fav', '정제수, 글리세린, 판테놀'), P('better', '정제수, 판테놀', { brand: 'B' })], { purchases: buy(9, 5), tieWidth: 0 })), ['better', 'fav']);
});
test('점수: 미구매 브랜드 우선을 켜면 브랜드 가점을 끄고, 신제품 우선만 켜면 유지한다', () => {
  const purchases = [1, 2, 3].map(i => ({ productId: 'b' + i, brand: 'A', date: '2026-06-01', satisfaction: 5 }));
  const list = [P('fav', '정제수, 판테놀'), P('new', '정제수, 글리세린, 부틸렌글라이콜, 판테놀', { brand: 'B' }), P('fresh', '정제수, 글리세린, 판테놀', { releasedAt: '2026-10-01' })];
  assert.deepEqual(ids(run(list, { purchases })), ['fav', 'fresh', 'new']);
  const a = run(list, { purchases, newBrandFirst: true }); assert.deepEqual(ids(a), ['new', 'fav', 'fresh']); assert.ok(a.groups[0].picks.every(x => x.brandBonus === 0));
  const b = run(list, { purchases, newProductFirst: true }); assert.deepEqual(ids(b), ['fresh', 'fav', 'new']); assert.equal(b.groups[0].picks[0].brandBonus, .1);
});
test('점수: 동점끼리만 무작위로 고르고, 차이가 분명한 순서는 바뀌지 않는다', () => {
  const list = [P('top', '판테놀'), ...['a', 'b', 'c', 'd'].map(x => P(x, '정제수, 판테놀')), P('low', '정제수, 글리세린, 판테놀')];
  let seed = 1; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, seen = new Set();
  for (let i = 0; i < 200; i++) { const r = ids(run(list, { n: 3, random })); assert.equal(r[0], 'top'); assert.ok(r.length === 3 && !r.includes('low')); seen.add(r[1]); }
  assert.deepEqual([...seen].sort(), ['a', 'b', 'c', 'd']);
  const near = [P('x', '정제수, 판테놀(5%)'), P('y', '정제수, 판테놀(4.8%)')], firsts = o => new Set(Array.from({ length: 100 }, () => ids(run(near, { random, ...o }))[0]));
  assert.equal(firsts({}).size, 2); assert.deepEqual([...firsts({ tieWidth: 0 })], ['x']);
  const again = () => { seed = 5; return ids(run(list, { random })); }; assert.deepEqual(again(), again());
  assert.throws(() => run(list, { n: 0 }), TypeError);
});
test('이 정도는 괜찮은 상품: 싫은 성분이 조금 들었고 비슷한 고객이 만족한 상품만 따로 낸다', () => {
  const small = '정제수, 판테놀, 카보머, 향료', list = [P('ok', small), P('few', small), P('low', small), P('clean', '정제수, 판테놀'), P('much', '향료, 판테놀'), P('two', small + ', 코코넛오일')];
  const similar = [['ok', 120, 96], ['few', 29, 29], ['low', 120, 70], ['clean', 500, 490], ['much', 500, 490], ['two', 500, 490]].map(([productId, people, satisfied]) => ({ productId, people, satisfied }));
  const r = run(list, { similar, n: 1 }), g = r.groups[0];
  assert.deepEqual([g.picks.map(x => x.productId), g.okay.map(x => x.productId)], [['clean'], ['ok']]); close(g.okay[0].similar.rate, 106 / 140);
  assert.deepEqual(r.excluded.map(x => x.productId), ['much', 'two']);
  assert.deepEqual(ids(run(list, { similar })).slice().sort(), ['clean', 'few', 'low']);
  assert.deepEqual(run(list, { similar, nOkay: 0 }).groups[0].okay, []);
  const re = run(list, { similar, badIngredients: [{ name: '향료', reaction: true }] }); assert.deepEqual(re.groups[0].okay, []);
  assert.deepEqual(run([P('ok', small)], { similar: [{ productId: 'ok', people: 50, satisfied: 90 }] }).groups[0].okay, []);
});
test('성분 찾기의 결과를 상품 추천에 그대로 넣을 수 있다', () => {
  const r = est(reviews), list = [P('a', '정제수, 병풀추출물'), P('b', '정제수, 향료, 판테놀')];
  const x = run(list, { goodIngredients: r.goodIngredients, badIngredients: r.badIngredients }); assert.deepEqual([ids(x), x.excluded[0].productId], [['a'], 'b']);
});
