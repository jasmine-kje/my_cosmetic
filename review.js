// 1. 선택형 리뷰. 만족도만 필수이고 나머지는 선택이다
export const SATISFACTION = ['불만족', '아쉬움', '보통', '만족', '매우 만족'];
export const GOOD = ['보습', '진정', '산뜻함', '순함', '흡수력', '발림성', '피부결', '향'];
export const BAD = ['건조함', '번들거림', '끈적임', '밀림', '따가움', '트러블', '향'];
const REACTION = ['따가움', '트러블'];

// 저장 전에 거른다. 문제가 있으면 errors에 담고 review는 null
export function createReview({ productId, satisfaction, good = [], bad = [], text = '' } = {}) {
  const errors = [];
  if (!productId) errors.push('제품 없음');
  if (!SATISFACTION.includes(satisfaction)) errors.push('만족도 선택 필요');
  if (good.some(x => !GOOD.includes(x))) errors.push('좋았던 점 항목 오류');
  if (bad.some(x => !BAD.includes(x))) errors.push('아쉬웠던 점 항목 오류');
  return { errors, review: errors.length ? null : { productId, satisfaction, good: [...new Set(good)], bad: [...new Set(bad)], text: String(text).trim() } };
}

// 만족도가 높아도 따가움이나 트러블이 있었으면 만족 제품으로 세지 않는다
export const hasReaction = r => (r.bad || []).some(x => REACTION.includes(x));
export const isLiked = r => SATISFACTION.indexOf(r.satisfaction) >= 3 && !hasReaction(r);
export const isDisliked = r => hasReaction(r) || ['불만족', '아쉬움'].includes(r.satisfaction);

// 체험단 선정은 글을 쓴 리뷰만 대상으로 한다
export const forTester = r => !!r.text;
