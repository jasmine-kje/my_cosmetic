// 실행: node --test
const test = require('node:test'), assert = require('node:assert/strict');
const { analyzeIngredients, rankProducts } = require('./ingredient-recommend.js');

const G = '정제수, 글리세린, 판테놀, 병풀추출물, 카보머', B = '정제수, 글리세린, 코코넛오일, 향료';
const reviews = Array.from({ length: 10 }, (_, i) => i < 6 ? { productId: i, ingredients: G, satisfaction: 4, goodPoints: ['진정'] } : i < 9 ? { productId: i, ingredients: B, satisfaction: 1, badPoints: ['향'] } : { productId: i, ingredients: '정제수, 카보머', satisfaction: 3 });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
const P = (productId, ingredients, o = {}) => ({ productId, name: productId, brand: 'A', ingredients, ...o });
const run = (products, o = {}) => rankProducts({ products, recommended: ['판테놀'], avoided: ['향료', '코코넛오일'], today: '2026-12-31', ...o });
const ids = r => r.picks.map(x => x.productId);
const one = (ing, o, p) => { const r = run([P('x', ing, p)], o); return r.picks[0] || r.excluded[0].reason; };

test('성분 찾기: 추천·비추천 후보와 근거', () => {
  const r = analyzeIngredients(reviews);
  assert.deepEqual(r.recommend.map(x => [x.name, x.count, x.of]), [['판테놀', 6, 6], ['병풀추출물', 6, 6]]);
  assert.deepEqual(r.avoid.map(x => [x.name, x.count, x.of, x.reaction]), [['향료', 3, 3, false], ['코코넛오일', 3, 3, false]]);
  assert.ok(analyzeIngredients(reviews.map(x => x.satisfaction === 1 ? { ...x, badPoints: ['트러블'] } : x)).avoid.every(x => x.reaction));
});
test('성분 찾기: 9개는 분석하지 않고, 빠진 정보와 중복 리뷰를 처리한다', () => {
  const r = analyzeIngredients([...reviews.slice(0, 9), { satisfaction: 4 }, null, { ingredients: G, satisfaction: '4' }]);
  assert.deepEqual([r.ready, r.products, r.needed, r.skipped, r.recommend], [false, 9, 1, 3, []]);
  assert.equal(analyzeIngredients([...reviews, { ...reviews[8], productId: 0 }]).liked, 5);
  assert.throws(() => analyzeIngredients(null), TypeError);
});
test('성분 찾기: 좋았던 점은 관련 성분의 점수만 올린다', () => {
  const s = g => analyzeIngredients(reviews.map(x => ({ ...x, goodPoints: g }))).recommend[0].score;
  close(s(['진정']) / s([]), 2); close(s(['발림성', '향', '순함', '산뜻함', '흡수력']), s([]));
});
test('함량: 적힌 함량이 순서보다 우선한다', () => {
  close(one('정제수, 스쿠알란(150,000ppm), 판테놀(5%)').score, .4 + .3 * Math.log10(5));
  assert.equal(one('정제수, 스쿠알란(150,000ppm)', { recommended: ['스쿠알란'] }).matched[0].percent, 15);
  assert.equal(one('정제수, 판테놀 10,000ppm').matched[0].percent, 1);
  assert.deepEqual(ids(run([P('front', '정제수, 판테놀(0.1%)'), P('back', '정제수, 글리세린, 부틸렌글라이콜, 판테놀(5%)')])), ['back', 'front']);
  assert.equal(one('정제수, 판테놀', {}, { amounts: { Panthenol: 2 } }).matched[0].percent, 2);
  assert.equal(one('정제수, 판테놀(500%)').matched[0].percent, null);
});
test('함량: 모르면 순서로 추정하고, 1% 이하 구간에서는 순서를 보지 않는다', () => {
  close(one('정제수, 글리세린, 판테놀').score, 1 / 1.24);
  close(one('정제수, 카보머, 판테놀').score, .25); close(one('정제수, 카보머, 잔탄검, 알란토인, 판테놀').score, .25);
  const ten = Array.from({ length: 9 }, (_, i) => '성분' + 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈ'[i]).join(', ');
  close(one(ten + ', 판테놀').score, 1 / (1 + .12 * 9)); close(one(ten + ', 하나, 판테놀').score, .25);
});
test('비추천 성분: 1개이고 영향이 작을 때만 감점하고 남긴다', () => {
  const r = one('정제수, 판테놀, 카보머, 향료');
  assert.deepEqual(r.caution, [{ name: '향료', rank: 4, percent: null }]); close(r.score, .7 / 1.12);
  assert.match(one('정제수, 판테놀, 향료, 카보머'), /영향 큼/);
  assert.equal(one('정제수, 향료(1%), 판테놀').caution.length, 1);
  assert.match(one('정제수, 판테놀, 카보머, 향료(1.1%)'), /영향 큼/);
  assert.match(one('정제수, 판테놀, 카보머, 향료, 코코넛오일(0.01%)'), /비추천 성분 2개/);
  assert.match(one('판테놀, 카보머, 향료(0.001%)', { avoided: [{ name: '향료', reaction: true }] }), /피부 반응/);
});
test('브랜드 가점: 2번 이상 사고 만족도가 낮지 않을 때만, 최대 10%', () => {
  const buy = (n, satisfaction, date = '2026-06-01') => Array.from({ length: n }, (_, i) => ({ productId: 'b' + i, brand: 'A', date, satisfaction }));
  const bonus = purchases => one('정제수, 판테놀', { purchases }).brandBonus;
  assert.deepEqual([buy(1, 5), buy(2, 5), buy(3, 5), buy(9, 5), buy(2), buy(3, 3), buy(3, 2), buy(3, 5, '2025-12-31'), buy(3, 5, '2026-01-01')].map(bonus), [0, .05, .1, .1, .05, .1, 0, 0, .1]);
  assert.deepEqual(ids(run([P('fav', '정제수, 글리세린, 판테놀'), P('better', '정제수, 판테놀', { brand: 'B' })], { purchases: buy(9, 5) })), ['better', 'fav']);
});
test('우선 노출: 미구매 브랜드를 켜면 브랜드 가점을 끄고, 신제품만 켜면 가점을 유지한다', () => {
  const purchases = [1, 2, 3].map(i => ({ productId: 'b' + i, brand: 'A', date: '2026-06-01', satisfaction: 5 }));
  const list = [P('fav', '정제수, 판테놀'), P('new', '정제수, 글리세린, 부틸렌글라이콜, 판테놀', { brand: 'B' }), P('fresh', '정제수, 글리세린, 판테놀', { releasedAt: '2026-10-01' })];
  assert.deepEqual(ids(run(list, { purchases })), ['fav', 'fresh', 'new']);
  const a = run(list, { purchases, newBrandFirst: true }); assert.deepEqual(ids(a), ['new', 'fav', 'fresh']); assert.ok(a.picks.every(x => x.brandBonus === 0));
  const b = run(list, { purchases, newProductFirst: true }); assert.deepEqual(ids(b), ['fresh', 'fav', 'new']); assert.equal(b.picks[0].brandBonus, .1);
});
test('상품 순위: 구매한 상품, 추천 성분이 없는 상품, 전성분이 없는 상품은 뺀다', () => {
  const r = run([P('had', '판테놀'), P('none', '정제수'), P('empty', '')], { purchases: [{ productId: 'had', brand: 'A', date: '2020-01-01' }] });
  assert.deepEqual(r.excluded.map(x => x.reason), ['이미 구매한 상품', '추천 성분 없음', '전성분 없음']); assert.deepEqual(r.picks, []);
  assert.throws(() => rankProducts({ products: [], recommended: [] }), TypeError);
});
