# 내 화장대

가진 화장품의 사용기한을 챙기고, 써본 기록으로 다음 제품이 나와 맞을지 점수로 알려주는 개인용 웹앱입니다. Claude의 비공개 페이지(아티팩트)로 돌아갑니다.

**내 클로드에 만들어 쓰려면 [INSTALL.md](INSTALL.md)를 보세요.**

## 구조

| 파일 | 내용 |
|---|---|
| `app/index.html` | 화면, 저장소 연결 |
| `app/logic.js` | 판정 규칙. 화면과 저장소를 모르는 순수 계산 |
| `app/dict.js` | 기본 성분 사전: 역할, 다른 이름, 흔한 성분 |
| `test/logic.test.js` | 규칙 테스트 |

이 저장소에는 코드만 둡니다. 제품, 점수, 피부 정보는 페이지에 딸린 DB에 있고 여기에 올리지 않습니다.

## 살까 말까 점수

50점에서 시작해 더하고 뺍니다. 앞에 적힌 성분일수록 크게 반영합니다.

1. 이미 써본 제품인지
2. 잘 맞은 제품, 안 맞은 제품과 성분이 겹치는 정도
3. 의심 성분: 피부 반응이 있던 제품에 자주 있고 잘 맞은 제품에는 드문 성분. 있으면 최대 60점
4. 피부 타입과 고민
5. 리뷰 요약: 나와 피부가 같은 사람의 후기를 크게, 읽은 리뷰가 적으면 작게
6. 피하는 성분: 있으면 최대 20점

| 점수 | 결론 |
|---|---|
| 65 이상 | 잘 맞을 것 같아요 |
| 41~64 | 무난해 보여요 |
| 26~40 | 조심해서 써보세요 |
| 25 이하, 또는 피하는 성분 있음 | 피하는 게 좋겠어요 |

가중치는 경험적으로 잡은 값이며 의학적 진단이 아닙니다.

## DB

- `items/{id}`: 내 제품. `name brand cat status opened pao exp ing good bad moist gentle spread again tags memo ended summary`
- `products/{id}`: 찾아둔 제품. `name brand cat price pao ing source checkedAt summary`
- `profile/me`: `types worries avoid[{name, by}]`
- `dict/custom`: `entries[{n, r[], by}]`. 기본 사전보다 우선

`summary`는 리뷰 원문 없이 요점만 둡니다.

```json
{
  "good": "좋았던 경우", "bad": "안 좋았던 경우", "hint": "참고", "basis": "리뷰 20개 요약",
  "read": 20,
  "cases": [{ "skin": ["민감성"], "effect": "bad", "what": "좁쌀", "n": 3 }]
}
```

`skin`에는 앱의 피부 타입과 고민 이름만 씁니다. `n`은 그런 후기의 수입니다.

## 테스트

```sh
node --test test/*.test.js
```
