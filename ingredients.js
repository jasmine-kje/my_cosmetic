// 전성분 읽기. 같은 성분의 다른 표기를 하나로 맞추고 성분표 순서를 지킨다
import D from './dictionary.js';

export const BASE = new Set(D.base);

export const norm = s => {
  const k = String(s || '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[\d.,]+\s*(%|ppm|ppb)/g, '').replace(/[\s.*]+/g, '');
  return Object.hasOwn(D.alias, k) ? D.alias[k] : k;
};

// "1,2-헥산다이올"의 쉼표는 구분자가 아니다. 돌려주는 순서가 곧 성분표 순서다
export const parse = t => {
  t = String(t || '').replace(/(\d),(\d)/g, '$1\u0001$2');
  t = /[,;、]/.test(t) ? t.replace(/\n/g, ' ') : t.replace(/\n/g, ',');
  return [...new Set(t.split(/[,;、·]/).map(x => norm(x.replace(/\u0001/g, ','))).filter(x => x && x.length < 80))];
};

// 앞쪽 성분일수록 크게: 1번째 1.0, 6번째 0.63, 11번째 0.45, 26번째 0.25
export const weight = i => 1 / (1 + i * 0.12);

export const rolesOf = x => D.exact[x] || Object.keys(D.roles).filter(r => D.roles[r].some(w => x.includes(w)));

// 제형을 만드는 성분은 어디에나 있어 분석에서 뺀다
const FILLER = /트라이글리세라이드|글라이콜$|셀룰로오스|글루타메이트|타우레이트/;
export const plain = n => BASE.has(n) || (!rolesOf(n).length && (FILLER.test(n) || D.neutral.some(w => n.includes(w))));

// 성분표 list에서 name에 해당하는 성분. "병풀"처럼 일부만 적어도 찾는다
export const find = (name, list) => {
  const a = norm(name);
  return a ? list.filter(x => x === a || (a === '에탄올' ? x === '변성알코올' : a.length > 1 && x.includes(a))) : [];
};
