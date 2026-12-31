// 리뷰 기반 추천·비추천 성분 분석
// 고객 한 명의 리뷰와 전성분을 넣으면 추천 성분 후보와 비추천 성분 후보가 나온다.
// 이 파일 하나로 동작한다. 화면, DB, 서버, AI, 외부 패키지를 쓰지 않는다.

// ── 기준값. 실제 데이터로 확인한 뒤 조정한다
const RULE = {
  minProducts: 10,      // 분석에 필요한 평가 제품 수
  likedFrom: 4,         // 만족도 4(만족), 5(매우 만족)는 만족 제품
  dislikedTo: 2,        // 만족도 1(불만족), 2(아쉬움)는 불만족 제품
  recommendCount: 3,    // 추천: 만족 제품 3개 이상에 함유
  recommendRatio: 1.5,  // 추천: 그 외 제품보다 1.5배 이상 자주 함유
  avoidCount: 2,        // 비추천: 불만족 제품 2개 이상에 함유
  avoidRatio: 2,        // 비추천: 만족 제품보다 2배 이상 자주 함유
  maxResults: 8,        // 각각 최대 8개
};

// 입력과 출력의 자세한 설명은 README에 있다
// reviews: [{ productId, ingredients: '전성분(성분표 순서 그대로)', satisfaction: 1~5, goodPoints: [], badPoints: [] }]
function analyzeIngredients(reviews) {
  if (!Array.isArray(reviews)) throw new TypeError('reviews는 배열이어야 합니다');
  // 1. 같은 제품은 마지막 리뷰만 남기고, 전성분과 만족도가 모두 있는 제품만 쓴다
  const last = new Map(reviews.map((r, i) => [r?.productId ?? `row-${i}`, r]));
  const rows = [...last.values()]
    .map(r => ({ list: parseIngredients(r?.ingredients), score: r?.satisfaction, good: listOf(r?.goodPoints), bad: listOf(r?.badPoints) }))
    .filter(r => r.list.length && [1, 2, 3, 4, 5].includes(r.score));

  // 2. 만족 제품과 불만족 제품으로 나눈다. 피부 반응이 있었으면 만족도와 상관없이 불만족이다
  const reacted = r => r.bad.some(x => REACTION.includes(x));
  const liked = rows.filter(r => r.score >= RULE.likedFrom && !reacted(r));
  const disliked = rows.filter(r => r.score <= RULE.dislikedTo || reacted(r));
  const others = rows.filter(r => !liked.includes(r)); // 만족 제품이 아닌 전부

  const result = { ready: rows.length >= RULE.minProducts, products: rows.length, needed: Math.max(0, RULE.minProducts - rows.length), skipped: last.size - rows.length, liked: liked.length, disliked: disliked.length, recommend: [], avoid: [] };
  if (!result.ready) return result;

  // 3. 비추천 후보: 불만족 제품에 자주 있고 만족 제품에는 드문 성분
  if (disliked.length >= RULE.avoidCount && liked.length >= 2) for (const name of namesIn(disliked)) {
    if (isCommon(name)) continue;
    const having = disliked.filter(r => r.list.includes(name)), ratio = share(name, disliked) / share(name, liked);
    if (having.length < RULE.avoidCount || ratio < RULE.avoidRatio) continue;
    // 아쉬웠던 점과 이어지는 성분은 순위를 최대 2배까지 올린다. 예: 아쉬웠던 점 '향' → 향료
    const related = having.filter(r => r.bad.some(x => has(BAD_LINK[x], name))).length / having.length;
    result.avoid.push({ name, count: having.length, of: disliked.length, score: ratio * (0.5 + position(name, having)) * (1 + related) });
  }

  // 4. 추천 후보: 만족 제품에 자주 있고 그 외 제품에는 드문 성분. 비추천 후보와 향·자극 성분은 뺀다
  const avoided = new Set(result.avoid.map(x => x.name));
  if (liked.length >= RULE.recommendCount) for (const name of namesIn(liked)) {
    const known = has(EFFECTIVE, name) || has(OILY, name);
    if (avoided.has(name) || isCommon(name) || has(FRAGRANCE, name) || isIrritant(name) || !(known || PLANT.test(name))) continue;
    const having = liked.filter(r => r.list.includes(name)), ratio = share(name, liked) / share(name, others);
    if (having.length < RULE.recommendCount || ratio < RULE.recommendRatio) continue;
    // 좋았던 점과 이어지는 성분은 순위를 최대 2배까지 올린다. 예: 좋았던 점 '진정' → 병풀추출물
    const related = having.filter(r => r.good.some(x => has(GOOD_LINK[x], name))).length / having.length;
    result.recommend.push({ name, count: having.length, of: liked.length, score: ratio * (known ? 1 : 0.6) * (0.5 + position(name, having)) * (having.length / liked.length) * (1 + related) });
  }

  // 5. 점수가 높은 순서로 정리한다
  for (const k of ['recommend', 'avoid']) result[k] = result[k].sort((a, b) => b.score - a.score).slice(0, RULE.maxResults);
  return result;
}

// ── 계산에 쓰는 작은 함수
const listOf = x => Array.isArray(x) ? x : [];
const namesIn = rows => new Set(rows.flatMap(r => r.list));
const has = (words, name) => (words || []).some(w => name.includes(w));
// 함유 비율. 제품 수가 적을 때 0%나 100%로 치우치지 않게 0.5와 1을 더한다
const share = (name, rows) => (rows.filter(r => r.list.includes(name)).length + 0.5) / (rows.length + 1);
// 성분표 위치. 앞쪽일수록 크다: 1번째 1.0, 6번째 0.63, 11번째 0.45
const position = (name, rows) => rows.reduce((s, r) => s + 1 / (1 + r.list.indexOf(name) * 0.12), 0) / rows.length;
const isIrritant = name => name === '에탄올' || has(IRRITANT, name);
const isCommon = name => COMMON.includes(name) || (!has(EFFECTIVE, name) && !has(OILY, name) && !has(FRAGRANCE, name) && !isIrritant(name) && (FILLER.test(name) || has(FORMULA, name)));

// 전성분 글자를 성분 이름 목록으로 바꾼다. 영문·옛 표기는 한 이름으로 맞추고 함량 표기는 지운다
function parseIngredients(text) {
  let t = String(text || '').replace(/(\d),(\d)/g, '$1\u0001$2'); // "1,2-헥산다이올"의 쉼표는 구분자가 아니다
  t = /[,;、]/.test(t) ? t.replace(/\n/g, ' ') : t.replace(/\n/g, ',');
  return [...new Set(t.split(/[,;、·]/).map(x => unifyName(x.replace(/\u0001/g, ','))).filter(x => x && x.length < 80))];
}
function unifyName(name) {
  const k = name.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[\d.,]+\s*(%|ppm|ppb)/g, '').replace(/[\s.*]+/g, '');
  return Object.hasOwn(SAME_NAME, k) ? SAME_NAME[k] : k;
}

// ── 성분 목록. 자체 성분 사전이 있으면 이 부분만 바꾼다
// 피부 반응으로 보는 아쉬웠던 점
const REACTION = ['따가움', '트러블'];
// 거의 모든 제품에 있어 분석에서 빼는 성분(이름이 같을 때)
const COMMON = ['정제수', '글리세린', '부틸렌글라이콜', '프로판다이올', '다이프로필렌글라이콜', '1,2-헥산다이올', '에틸헥실글리세린', '카보머', '잔탄검', '트로메타민', '다이소듐이디티에이', '하이드록시아세토페논', '펜틸렌글라이콜', '토코페롤'];
// 제형을 만드는 성분이라 분석에서 빼는 성분(이름에 들어 있을 때)
const FORMULA = ['다이메티콘', '사이클로펜타실록산', '실리카', '만니톨', '카프릴레이트', '카프레이트', '카보네이트', '헥사노에이트', '스테아레이트', '팔미테이트', '라우레이트', '올리에이트', '베헤닐알코올', '세틸알코올', '세테아릴알코올', '스테아릴알코올', '아라키딜알코올', 'c14-22알코올', '글루코사이드', '코폴리머', '크로스폴리머', '폴리아크릴레이트', '레시틴', '스테아릭애씨드', '팔미틱애씨드', '아라키딕애씨드', '올레익애씨드', '폴리아이소부텐', '소듐하이드록사이드', '시트릭애씨드', '소듐시트레이트', '페녹시에탄올', '클로페네신', '티타늄디옥사이드', '징크옥사이드', '아이런옥사이드', '마이카'];
const FILLER = /트라이글리세라이드|글라이콜$|셀룰로오스|글루타메이트|타우레이트/;
// 피부 효능이 알려진 성분. 추천 후보가 될 수 있다
const MOISTURE = ['글리세린', '하이알루로', '히알루론', '베타인', '스쿠알란', '소듐피씨에이', '트레할로스', '판테놀', '우레아', '글리세레스', '폴리글루타믹', '꿀추출물'];
const BARRIER = ['세라마이드', '콜레스테롤', '피토스핑고신', '스핑고리피드', '팔미타마이드엠이에이', '라우라마이드엠이에이'];
const SOOTHING = ['판테놀', '알란토인', '병풀', '마데카', '아시아티코', '아시아틱', '약모밀', '어성초', '감초', '글리시리', '글리시레티닉', '비사보롤', '쑥', '알로에'];
const SMOOTHING = ['살리실릭애씨드', '글라이콜릭애씨드', '락틱애씨드', '만델릭애씨드', '글루코노락톤', '티트리', '징크피씨에이', '아젤라익애씨드'];
const BRIGHTENING = ['나이아신아마이드', '아스코빅', '아스코빌', '트라넥사믹', '알부틴', '글루타티온', '비사보롤', '유용성감초', '닥나무'];
const FIRMING = ['아데노신', '레티놀', '레티날', '레티닐', '레틴알', '레틴아마이드', '펩타이드', '바쿠치올', '콜라겐'];
const EFFECTIVE = [...MOISTURE, ...BARRIER, ...SOOTHING, ...SMOOTHING, ...BRIGHTENING, ...FIRMING];
// 식물 성분도 추천 후보가 될 수 있지만 점수를 0.6배로 낮춘다
const PLANT = /추출물|발효|오일|버터|잎수|꽃수/;
const OILY = ['버터', '코코넛오일', '코코넛야자오일', '미네랄오일', '페트롤라툼', '라놀린', '올리브오일', '아이소프로필미리스테이트', '아이소프로필팔미테이트'];
// 추천 후보로 내지 않는 향·자극 성분
const FRAGRANCE = ['향료', '리모넨', '리날룰', '리날로올', '시트로넬올', '제라니올', '시트랄', '쿠마린', '유제놀', '파네솔', '헥실신남알', '벤질살리실레이트', '벤질벤조에이트', '라벤더오일', '베르가모트'];
const IRRITANT = ['변성알코올', '멘톨', '캠퍼', '페퍼민트', '유칼립투스', '시나몬', '계피', '레몬껍질오일'];
// 좋았던 점과 이어지는 성분. 여기 없는 항목은 계산에 쓰지 않는다
const GOOD_LINK = { 보습: [...MOISTURE, ...BARRIER], 진정: SOOTHING, 피부결: SMOOTHING };
// 아쉬웠던 점과 이어지는 성분. 여기 없는 항목은 계산에 쓰지 않는다
const BAD_LINK = { 번들거림: OILY, 끈적임: OILY, 따가움: [...IRRITANT, '에탄올'], 향: FRAGRANCE };
// 같은 성분의 다른 이름
const SAME_NAME = {
  water: '정제수', aqua: '정제수', glycerin: '글리세린', fragrance: '향료', parfum: '향료', perfume: '향료', 향: '향료', 인공향료: '향료',
  niacinamide: '나이아신아마이드', 니아신아마이드: '나이아신아마이드', panthenol: '판테놀', butyleneglycol: '부틸렌글라이콜', squalane: '스쿠알란',
  ceramidenp: '세라마이드엔피', cholesterol: '콜레스테롤', allantoin: '알란토인', adenosine: '아데노신', retinol: '레티놀', betaine: '베타인',
  sodiumhyaluronate: '소듐하이알루로네이트', madecassoside: '마데카소사이드', limonene: '리모넨', linalool: '리날룰', dimethicone: '다이메티콘',
  alcoholdenat: '변성알코올', alcohol: '에탄올', 알코올: '에탄올', 알콜: '에탄올', 에틸알코올: '에탄올', salicylicacid: '살리실릭애씨드', 살리실산: '살리실릭애씨드',
  // 의약품 성분표에서 쓰는 이름을 화장품 이름으로 맞춘다
  덱스판테놀: '판테놀', 니코틴산아미드: '나이아신아마이드', 토코페롤아세테이트: '토코페릴아세테이트', 에녹솔론: '글리시레티닉애씨드',
  백색바셀린: '페트롤라툼', 바셀린: '페트롤라툼', 유동파라핀: '미네랄오일', 경질유동파라핀: '미네랄오일', 디메티콘: '다이메티콘', 산화아연: '징크옥사이드',
  프로필렌글리콜: '프로필렌글라이콜', 락트산: '락틱애씨드', 조합향료: '향료', 이소프로필팔미테이트: '아이소프로필팔미테이트', 이소프로필미리스테이트: '아이소프로필미리스테이트',
};

module.exports = { analyzeIngredients };
