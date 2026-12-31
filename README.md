# 성분 기반 화장품 추천 알고리즘

## 1. 목적

- 고객 리뷰와 전성분 기반의 개인별 적합 성분 추정
- 적합 성분을 함유한 상품의 카테고리별 추천
- 기존 쇼핑 시스템에 삽입 가능한 독립 로직 제공

화면, DB, 서버는 포함하지 않음. 개인이 작성한 제안용 참고 코드이며, 올리브영의 공식 코드가 아님.

## 2. 설명

### 구성

| 구분 | A. 성분 추정 | B. 상품 추천 |
|---|---|---|
| 함수 | `estimateIngredients` | `recommendProducts` |
| 입력 | 고객 1명의 리뷰, 평가 제품의 전성분 | 좋은 성분 리스트, 싫은 성분 리스트, 추천 개수 n, 카테고리, 상품 목록과 전성분 |
| 출력 | 좋은 성분·싫은 성분 후보, 확률, 근거의 양 | 카테고리별 추천 상품, 조건부 적합 상품, 제외 상품과 사유 |
| 알고리즘 | 베이지안 추정(베타 분포) | 필터링 → 점수 계산 → 동점 무작위 선택 |

학습된 모델, 생성형 AI, 외부 패키지는 사용하지 않음.

### 원리

1. **성분 추정:** 성분 함유 제품과 미함유 제품의 만족률 비교. 리뷰가 적으면 고객의 평소 만족률에 가깝게, 많으면 실제 평가에 가깝게 추정
2. **고객 확정:** 추정 후보 중 고객이 확정한 성분만 추천에 사용하는 방식 권장
3. **필터링:** 카테고리, 판매 여부, 좋은 성분 함유, 구매 이력, 싫은 성분 순서로 제외
4. **점수 계산:** 실제 함량 우선, 미확인 시 성분표 순서로 추정. 자주 구매한 브랜드 가점
5. **조건부 적합 상품:** 싫은 성분 1개를 소량 함유하나, 유사 피부타입 고객의 만족 비율이 높은 상품을 별도 제시

입력·출력 항목, 계산식, 기준값, SQL 예시: [알고리즘 명세](docs/algorithm.md)

### 시뮬레이션 결과

**가상 상품 10,000개와 가상 고객 400명 기준이며, 실제 고객 데이터가 아님.** 고객당 리뷰 20개.

| 항목 | 결과 |
|---|---|
| 좋은 성분 함유 상품 비율 | 무작위 52% → 추정 성분 기준 88% |
| 싫은 성분 함유 상품 비율 | 무작위 30% → 추정 성분 기준 7% |
| 좋은 성분 후보 정확도 | 49% |
| 싫은 성분 후보 정확도 | 20% |
| 처리 시간(가상 상품 100만 개, 카테고리 1개) | 성분 1개 9ms, 흔한 성분 3개 346ms |

실험 조건, 추천 예시, 이전 방식과의 비교: [시뮬레이션 결과](docs/simulation.md)

### 제한 사항

- 기준값은 실제 고객 데이터로 검증되지 않음
- 싫은 성분 후보의 정확도가 낮아 고객 확정 단계 필요
- 상품 1억 개 규모의 처리 속도는 측정하지 않음
- 의학적 진단이나 알레르기 검사를 대체하지 않음

## 3. 실행 방법

### 요구 사항

Node.js 18 이상. 별도 설치 패키지 없음.

### 내려받기와 테스트

```sh
git clone -b custom_algorithm https://github.com/jasmine-kje/my_cosmetic.git
cd my_cosmetic
node --test
```

### 실행 예시

아래 내용을 같은 폴더에 `example.js`로 저장한 후 `node example.js` 실행.

```js
const { toIngredientRows, estimateIngredients, recommendProducts } = require('./ingredient-recommend.js');

// 고객이 평가한 제품과 리뷰
const reviewed = [
  { productId: 'R1', ingredients: '정제수, 글리세린, 판테놀, 카보머', satisfaction: 5 },
  { productId: 'R2', ingredients: '정제수, 판테놀, 병풀추출물, 카보머', satisfaction: 4 },
  { productId: 'R3', ingredients: '정제수, 글리세린, 향료, 카보머', satisfaction: 1 },
  { productId: 'R4', ingredients: '정제수, 향료, 병풀추출물, 카보머', satisfaction: 2 },
];
const found = estimateIngredients({ reviews: reviewed, rows: reviewed.flatMap(toIngredientRows) });

// 추천 대상 상품
const products = [
  { productId: 'P1', name: '토너 A', brand: '브랜드 A', category: '토너', ingredients: '정제수, 판테놀, 카보머' },
  { productId: 'P2', name: '토너 B', brand: '브랜드 B', category: '토너', ingredients: '정제수, 향료, 판테놀, 카보머' },
  { productId: 'P3', name: '크림 C', brand: '브랜드 C', category: '크림', ingredients: '정제수, 글리세린, 판테놀, 카보머' },
];
const result = recommendProducts({
  goodIngredients: found.goodIngredients, // 실제 적용 시 고객이 확정한 성분만 입력
  badIngredients: found.badIngredients,
  products, rows: products.flatMap(toIngredientRows),
  n: 5, today: '2026-12-31',
});

console.log('좋은 성분:', found.goodIngredients.map(x => x.name));
console.log('싫은 성분:', found.badIngredients.map(x => x.name));
for (const c of result.categories) console.log(c.category, c.picks.map(x => x.name));
console.log('제외:', result.excluded);
```

실행 결과:

```
좋은 성분: [ '판테놀' ]
싫은 성분: [ '향료' ]
토너 [ '토너 A' ]
크림 [ '크림 C' ]
제외: [ { productId: 'P2', reason: '싫은 성분 많음: 향료' } ]
```

### 시스템 적용

1. `ingredient-recommend.js`를 서버 코드에 추가
2. 상품 등록 시 `toIngredientRows`로 전성분을 변환하여 DB에 저장
3. 리뷰와 구매 내역을 DB에서 조회하여 함수에 입력
4. 출력된 추천 상품과 사유를 화면에 표시

필요한 연결: 상품·전성분 DB, 고객 리뷰, 화면. 구매 내역과 유사 피부타입 고객의 만족도 집계는 선택 사항.

## 4. 파일 구성

| 파일 | 내용 |
|---|---|
| `ingredient-recommend.js` | 알고리즘 |
| `test.js` | 테스트 |
| `docs/algorithm.md` | 알고리즘 명세 |
| `docs/simulation.md` | 시뮬레이션 결과 |
| [`docs/올리브영_성분기반추천_제안.pptx`](docs/올리브영_성분기반추천_제안.pptx) | 제안서(21장) |
