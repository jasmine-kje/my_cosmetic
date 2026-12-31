const test = require('node:test'), assert = require('node:assert/strict');
require('../app/dict.js'); require('../app/logic.js');
const C = globalThis.Cosmetic;
const it = (id, ing, good, bad, tags = []) => ({ id, name: id, ing, good, bad, tags });
const J = (ing, ctx = {}, p = {}) => C.judge({ ing, ...p }, ctx);

test('전성분을 순서대로 나누고 이름을 통일한다', () => {
  assert.deepEqual(C.parse('정제수, 글리세린,1,2-헥산다이올, 향료(Fragrance), Panthenol 5%'), ['정제수', '글리세린', '1,2-헥산다이올', '향료', '판테놀']);
});
test('기록도 피부 정보도 리뷰도 없으면 점수를 내지 않는다', () => {
  const r = J('정제수,판테놀'); assert.equal(r.k, 'unknown'); assert.equal(r.score, null);
});
test('피하는 성분은 다른 점수가 좋아도 20점을 넘지 못한다', () => {
  const r = J('정제수,세라마이드엔피,판테놀,향료', { prof: { types: ['건성'], avoid: [{ name: '향료' }] } });
  assert.equal(r.k, 'no'); assert.ok(r.score <= 20);
});
test('알코올을 피해도 지방알코올은 걸리지 않는다', () => {
  assert.deepEqual(C.hit('알코올', ['세틸알코올', '변성알코올', '에탄올']), ['변성알코올', '에탄올']);
});
test('피부 타입에 따라 같은 제품의 점수가 달라진다', () => {
  const ing = '정제수,시어버터,세라마이드엔피', f = t => J(ing, { prof: { types: [t] } }).score;
  assert.ok(f('건성') > 50); assert.ok(f('지성') < 50);
});
test('고민도 반영된다', () => {
  assert.ok(J('정제수,나이아신아마이드', { prof: { worries: ['잡티'] } }).score > 50);
});
test('앞쪽에 있을수록 영향이 크다', () => {
  const tail = Array.from({ length: 20 }, (_, i) => '성분' + i).join(','), prof = { types: ['민감성'] };
  assert.ok(J('정제수,향료,' + tail, { prof }).score < J('정제수,' + tail + ',향료', { prof }).score);
  assert.ok(C.sim(['a', 'b', 'c', 'd'], ['a', 'b', 'x', 'y']) > C.sim(['c', 'd', 'a', 'b'], ['x', 'y', 'a', 'b']));
});
test('다른 사용자의 리뷰는 적합도에 영향을 주지 않는다', () => {
  const p = { name: '가', ing: '정제수, 글리세린, 판테놀' }, ctx = { items: [], prof: { types: ['민감성'] } };
  const summary = { read: 50, cases: [{ skin: ['민감성'], effect: 'bad', what: '좁쌀', n: 5 }] };
  assert.deepStrictEqual(C.judge({ ...p, summary }, ctx), C.judge(p, ctx));
});
test('의심 성분을 찾고, 있으면 60점을 넘지 못한다', () => {
  const items = [it('b1', '정제수,글리세린,코코넛오일,A', 2, 8, ['좁쌀']), it('b2', '정제수,글리세린,코코넛오일,B', 3, 5, ['가려움']), it('g1', '정제수,글리세린,세라마이드엔피,콜레스테롤', 9, 0), it('g2', '정제수,글리세린,C', 8, 1)];
  assert.deepEqual(C.suspects(items).list.map(x => x.n), ['코코넛오일']);
  assert.ok(J('정제수,세라마이드엔피,콜레스테롤,코코넛오일', { items, prof: { types: ['건성', '민감성'] } }).score <= 60);
  assert.equal(J('정제수,세라마이드엔피,콜레스테롤', { items }).k, 'yes');
});
test('향이나 가격 때문에 준 배드 점수로는 의심 성분을 만들지 않는다', () => {
  assert.equal(C.suspects([it('b1', 'x,y', 1, 9), it('b2', 'x,z', 1, 9), it('g1', 'q', 9, 0), it('g2', 'w', 9, 0)]).list.length, 0);
});
test('보여주는 점수의 합이 최종 점수와 같다', () => {
  const r = J('정제수,판테놀,세라마이드엔피', { prof: { types: ['건성'] } });
  assert.equal(50 + r.rows.reduce((s, x) => s + x.p, 0), r.score);
});
test('사전에 추가한 분류가 바로 쓰인다', () => {
  assert.deepEqual(J('신물질').unknown, ['신물질']);
  const r = J('신물질', { prof: { worries: ['붉은기'] }, custom: [{ n: '신물질', r: ['진정', '없는역할'] }] });
  assert.deepEqual(r.unknown, []); assert.ok(r.score > 50);
});
test('취향은 좋았던 제품의 특징 성분에서 뽑고, 흔한 성분과 향료는 뺀다', () => {
  const t = C.taste([{ ...it('g', '정제수,글리세린,다이메티콘,판테놀,향료,세라마이드엔피', 9, 0), cat: 'cream' }, { ...it('u', '정제수,레티놀'), status: 'using' }], []);
  assert.deepEqual([t.liked, t.keys, t.cats], [true, ['판테놀', '세라마이드엔피'], ['cream']]);
});
test('좋았던 제품이 없으면 쓰고 있는 제품을 기준으로 한다', () => {
  const t = C.taste([{ ...it('u', '정제수,레티놀'), status: 'using' }, { ...it('b', '정제수,판테놀', 1, 9), status: 'using' }], []);
  assert.deepEqual([t.liked, t.keys], [false, ['레티놀']]);
});
test('만족도는 -5~+5로 읽고, 예전 만족·불만족 점수도 같은 눈금으로 바꾼다', () => {
  assert.deepEqual([{ like: 3 }, { good: 9, bad: 1 }, { good: 5 }, { bad: 8 }, {}].map(C.score), [3, 4, 0, -4, null]);
});
test('가격이나 용기 때문에 불만족한 제품은 성분 비교에서 뺀다', () => {
  const p = cons => ({ id: 'x', name: 'x', ing: '정제수,특이성분A,특이성분B', like: -5, cons });
  assert.equal(J('정제수,특이성분A,특이성분B', { items: [p(['가격'])] }).rows.length, 0);
  assert.ok(J('정제수,특이성분A,특이성분B', { items: [p(['끈적임'])] }).score < 50);
});
test('만족도가 강할수록 비슷한 제품의 점수에 크게 반영한다', () => {
  const f = like => J('정제수,특이성분A,특이성분B', { items: [{ id: 'x', name: 'x', ing: '정제수,특이성분A,특이성분B', like }] }).score;
  assert.ok(f(5) > f(2));
});
test('고른 이유가 관련 성분의 점수를 바꾼다', () => {
  const items = [{ id: 'x', name: 'x', ing: '정제수,다른성분', like: 0, cons: ['번들거림'] }];
  assert.ok(J('정제수,시어버터', { items }).score < 50);
});
test('메모는 계산에 영향을 주지 않는다', () => {
  const f = memo => J('정제수,판테놀', { items: [{ id: 'x', name: 'x', ing: '정제수,판테놀', memo }] });
  assert.deepEqual(f('최고'), f(''));
});

test('연고류 성분도 점수와 추천 기준에 쓰고, 찾을 종류에서는 뺀다', () => {
  const o = { id: 'o', name: '연고', cat: 'oint', like: 5, ing: '정제수,알란토인,덱스판테놀' };
  const t = C.taste([o, { id: 'c', name: '크림', cat: 'cream', like: 4, ing: '정제수,판테놀' }]);
  assert.ok(t.keys.includes('알란토인')); assert.deepEqual(t.cats, ['cream']);
  assert.ok(J('정제수,알란토인,덱스판테놀,글리세린', { items: [o] }).score > 50);
  assert.ok(J(o.ing, { prof: { types: ['민감성'] } }, { cat: 'oint' }).score > 50);
});
test('의약품 성분 이름을 화장품 이름으로 맞춘다', () => {
  assert.deepEqual(C.parse('덱스판테놀, 니코틴산아미드, 백색바셀린, 조합향료(프레쉬로즈향)'), ['판테놀', '나이아신아마이드', '페트롤라툼', '향료']);
});
test('해외 성분표를 쓴 제품은 추천 기준에서 뺀다', () => {
  const a = { name: '가', like: 4, ing: '정제수,판테놀' }, b = { name: '나', like: 5, ing: '정제수,알란토인', ingBy: 'other', ingFrom: 'JP' };
  assert.deepEqual(C.taste([a, b]).from, ['가']);
  assert.deepEqual(C.taste([a, { ...b, ingFrom: '' }]).from, ['가', '나']);
});

const P = (kind, ctx, o) => C.plan(kind, ctx, o), SENS = { types: ['민감성'], worries: ['잡티'] };
test('선호 성분 추천은 만족한 제품이 있어야 하고, 비슷한 제품만 통과시킨다', () => {
  assert.equal(P('like', { items: [{ name: 'u', status: 'using', ing: '정제수,레티놀' }] }).need, 'liked');
  const ctx = { items: [{ name: 'g', like: 4, ing: '정제수,판테놀,세라마이드엔피' }] }, p = P('like', ctx);
  assert.ok(C.rate(p, { ing: '정제수,판테놀,세라마이드엔피,알란토인' }, ctx).score > 0);
  assert.ok(C.rate(p, { ing: '정제수,레티놀,실리카' }, ctx).skip);
});
test('효능 지정 추천은 고른 효능이 있고 맞지 않는 성분이 없어야 한다', () => {
  const ctx = { items: [], prof: SENS }, p = P('goal', ctx, { axes: ['잡티/미백'] });
  assert.equal(P('goal', ctx).need, 'pick');
  assert.match(C.rate(p, { ing: '정제수,나이아신아마이드,병풀추출물' }, ctx).why, /나이아신아마이드/);
  assert.ok(C.rate(p, { ing: '정제수,병풀추출물' }, ctx).skip);
  assert.ok(C.rate(p, { ing: '정제수,나이아신아마이드,멘톨' }, ctx).skip);
  assert.ok(C.rate(p, { ing: '정제수,나이아신아마이드,향료' }, { items: [], prof: { ...SENS, avoid: [{ name: '향료' }] } }).skip);
});
test('같은 제품에 매긴 만족도는 그 제품의 적합도에 영향을 주지 않는다', () => {
  const f = like => C.judge({ id: 'x', name: '가', ing: '정제수, 글리세린, 판테놀' }, { items: [{ id: 'x', name: '가', ing: '정제수, 글리세린, 판테놀', like }], prof: { types: ['건성'] } });
  for (const v of [5, -5]) assert.ok(!f(v).rows.some(r => /사용 이력/.test(r.t)));
  assert.equal(f(5).score, f(-5).score);
});

test('요인은 괄호 없이 항목과 성분만 적는다', () => {
  const r = J('정제수,글리세린,판테놀,향료', { items: [it('a', '정제수,판테놀', 9, 0)], prof: { types: ['건성', '민감성'], avoid: [{ name: '향료' }] } });
  assert.ok(r.rows.some(x => /^보습: /.test(x.t)));
  for (const t of [...r.rows.map(x => x.t), ...r.limits]) assert.ok(!/\(/.test(t), t);
});

const rev = (n, ing, like, tags = []) => ({ id: 'r' + n, name: '제품' + n, ing, like, tags });
const tenRev = [
  ...[1, 2, 3, 4, 5, 6].map(n => rev(n, '정제수,글리세린,나이아신아마이드,카프릴릭/카프릭트라이글리세라이드,판테놀', 4)),
  rev(7, '정제수,글리세린,코코넛오일,카프릴릭/카프릭트라이글리세라이드', -3), rev(8, '정제수,글리세린,코코넛오일,향료', -4), rev(9, '정제수,글리세린,알란토인', 0)];
test('맞춤 성분 분석은 전성분이 있는 리뷰 10개부터 한다', () => {
  const v = C.insight([...tenRev, rev(10, '', 5), { ...rev(1, '정제수', 3), id: 'dup' }]);
  assert.equal(v.ready, false); assert.equal(v.n, 9); assert.deepEqual(v.blank, ['제품10']); assert.equal(v.good.length + v.bad.length, 0);
});
test('만족 제품과 불만족 제품을 가르는 성분만 고르고 흔한 성분은 뺀다', () => {
  const items = [...tenRev, rev(10, '정제수,글리세린,판테놀,나이아신아마이드', 3)], v = C.insight(items), names = l => l.map(x => x.n).sort();
  assert.deepEqual(names(v.good), ['나이아신아마이드', '판테놀']); assert.deepEqual(names(v.bad), ['코코넛오일']);
});
test('불만족 제품이 2개가 안 되면 안 맞을 성분을 내지 않고, 주의 성분은 항상 포함한다', () => {
  const g = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => rev(n, '정제수,판테놀', 4));
  assert.deepEqual(C.insight([...g, rev(10, '정제수,코코넛오일', -5)]).bad, []);
  const items = [...g, rev(10, '정제수,코코넛오일', 1, ['좁쌀']), rev(11, '정제수,코코넛오일', 1, ['가려움'])], v = C.insight(items);
  for (const s of C.suspects(items).list) assert.ok(v.bad.some(x => x.n === s.n)); assert.ok(v.bad.length > 0);
});

test('성분 지정 추천은 적합으로 확정한 성분만 고를 수 있다', () => {
  const prof = { suit: [{ name: '병풀' }, { name: '코코넛오일' }], avoid: [{ name: '향료' }] }, x = { items: tenRev, prof };
  assert.equal(P('ingr', { items: tenRev, prof: {} }).need, 'suit'); assert.equal(P('ingr', x).need, 'pick');
  assert.equal(P('ingr', x, { ings: ['판테놀'] }).need, 'pick');
  const p = P('ingr', x, { ings: ['병풀', '판테놀'] }); assert.deepEqual(p.ings, ['병풀']); assert.equal(p.need, undefined);
  assert.equal(C.rate(p, { ing: '정제수,병풀추출물' }, { items: [], prof }).why, '지정 성분: 병풀추출물');
  assert.equal(C.rate(p, { ing: '정제수,세라마이드엔피,코코넛오일' }, { items: [], prof }).skip, '선택 성분 없음');
  assert.ok(C.rate(p, { ing: '정제수,병풀추출물,향료' }, { items: [], prof }).skip);
});

test('유사 제품 추천은 성분 몇 개만 같은 제품을 통과시키지 않는다', () => {
  const ctx = { items: [{ name: 'g', like: 4, ing: '정제수,판테놀,세라마이드엔피,알란토인,병풀추출물,베타인,스쿠알란' }] }, x = '가나다라마바사아자차카타파하'.split('').map(c => c + '추출물').join(',');
  assert.equal(C.rate(P('like', ctx), { ing: '정제수,' + x + ',판테놀,세라마이드엔피' }, ctx).skip, '성분 구성 유사도 낮음');
});

test('맞춤 추천은 메이크업을 기준 제품으로 쓰지 않는다', () => {
  const ing = '정제수, 글리세린, 나이아신아마이드, 판테놀, 세라마이드엔피', mk = (name, cat) => ({ name, cat, ing, like: 4, status: 'using' });
  assert.deepEqual(C.plan('like', { items: [mk('쿠션', 'makeup'), mk('크림', 'cream')], prof: {}, custom: [] }).from, ['크림']);
  assert.equal(C.plan('like', { items: [mk('쿠션', 'makeup')], prof: {}, custom: [] }).need, 'liked');
});
test('생활 환경은 핵심 관리 항목에 반영하고, 답이 없으면 예전과 같다', () => {
  const p = { types: ['중성'], worries: [] };
  assert.deepEqual(C.axesOf({ ...p, survey: { dry: '0' } }), C.axesOf(p));
  assert.ok(!C.axesOf(p).includes('산뜻함') && C.axesOf({ ...p, survey: { env: ['고온다습'] } }).includes('산뜻함'));
});
test('계절에 따라 같은 후보의 순위와 통과 여부가 달라진다', () => {
  assert.deepEqual([0, 2, 5, 8, 11].map(m => C.seasonNow(new Date(2026, m, 15))), ['겨울', '봄', '여름', '가을', '겨울']);
  const prof = { types: ['중성'], suit: [{ name: '판테놀' }] }, rich = { name: 'r', ing: '정제수,세라마이드엔피,판테놀,소듐하이알루로네이트,콜레스테롤' }, light = { name: 'l', ing: '정제수,판테놀,병풀추출물,나이아신아마이드' };
  const s = (p, season) => C.rate(C.plan('ingr', { items: [], prof }, { ings: ['판테놀'], season }), p, { items: [], prof }).score;
  assert.ok(s(rich, '겨울') - s(light, '겨울') > s(rich, '여름') - s(light, '여름'));
  assert.equal(C.plan('ingr', { items: [], prof }, { ings: ['판테놀'], season: '' }).season, undefined);
});
test('다른 사용자의 리뷰는 유사 제품 추천 순위에만 들어간다', () => {
  const items = [{ id: 'a', name: 'a', ing: '정제수,판테놀,세라마이드엔피', like: 4 }], prof = { types: ['민감성'], suit: [{ name: '판테놀' }] }, c = { items, prof };
  const x = { name: 'x', ing: '정제수,판테놀,세라마이드엔피,알란토인' }, sum = (effect, n) => ({ read: 20, cases: [{ skin: ['민감성'], effect, what: 'w', n }] });
  const L = C.plan('like', c), g = C.rate(L, { ...x, summary: sum('good', 4) }, c), n = C.rate(L, x, c), b = C.rate(L, { ...x, summary: sum('bad', 2) }, c);
  assert.ok(g.score > n.score && n.score > b.score); assert.match(C.rate(L, { ...x, summary: sum('bad', 5) }, c).skip, /부정 리뷰/);
  const I = C.plan('ingr', c, { ings: ['판테놀'] });
  assert.deepEqual(C.rate(I, { ...x, summary: sum('bad', 5) }, c), C.rate(I, x, c));
  assert.deepEqual(C.judge({ ...x, summary: sum('bad', 5) }, c), C.judge(x, c));
});
test('선호 브랜드는 만족 제품 2개부터, 적합 성분은 앞쪽에 쓰는 브랜드부터 보여준다', () => {
  const m = (name, brand, ing, like, cat = 'cream') => ({ id: name, name, brand, ing, like, cat });
  const items = [m('1', '가 나', '정제수,판테놀', 4), m('2', '가나', '정제수,판테놀', 3), m('3', '다', '정제수,글리세린,향료,병풀추출물,판테놀', 5), m('4', '라', '', 5, 'makeup'), m('5', '라', '', 5, 'makeup')];
  const r = C.brands(items, [], { suit: [{ name: '판테놀' }] }, []);
  assert.deepEqual(r.liked.map(b => [b.brand, b.good]), [['가 나', 2]]);
  assert.deepEqual(r.ings[0].brands.map(b => b.brand), ['가 나', '다']);
  assert.deepEqual(C.brands([], [], {}, []), { liked: [], ings: [] });
});
test('우선 노출은 켠 조건만 보고, 출시 월이 분명한 신제품만 센다', () => {
  const now = new Date(2026, 11, 31), items = [{ brand: '가 나' }], x = { brand: '다', rel: '2026-03' };
  assert.equal(C.priority(x, items, {}, now).rank, 0);
  assert.deepEqual(C.priority(x, items, { brand: true, fresh: true }, now).tags, ['미구매 브랜드', '신제품 2026.03 출시']);
  assert.equal(C.priority({ brand: '가나', rel: '' }, items, { brand: true, fresh: true }, now).rank, 0);
  assert.deepEqual(['2025-12', '2025-11', '2027-01', '2026', '2026-13'].map(r => C.isNew(r, now)), [true, false, false, false, false]);
});
