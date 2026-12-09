# ⛩ Trip To Osaka

오사카 여행 보조 웹앱 — 지도에서 장소를 저장하고, 일자별 일정·이동 시간·주차장·경비를 정리하고,
항공권·숙소·티켓 같은 예약 정보와 PDF·사진을 보관합니다. 친구와 같은 일정을 함께 편집할 수 있어요.

## 기능

- **오사카 지도**: 구글맵 스타일의 깔끔한 벡터 지도(OpenFreeMap)
  - **지명 자동 한국어 변환**: 도로·역·가게 이름까지 한국어로 표시 (`js/ko-labels.js`)
    - 형태소 분석(kuromoji.js)으로 한자 읽기를 구하고, 국립국어원 일본어 표기법으로 한글 변환
    - 駅→역, 市場→시장, ホテル→호텔 같은 단어와 오사카 지명(닛폰바시, 오사카성 등)은 사전으로 처리
    - 지도 오른쪽 위 버튼으로 `한국어` / `한국어+일본어` / `일본어 원문` 전환
- **장소 저장 · 검색**
  - 가게 이름, **일본어 주소**(예: `大阪市中央区道頓堀1-6-14`), **구글맵 링크**, `위도, 경도` 좌표로 검색
  - 국토지리원 주소 검색 + Photon + Nominatim을 동시에 사용, 검색어와 비슷한 순서로 정렬, 입력하는 동안 자동완성
  - 한국어 검색어는 오사카 지명·가게 사전, 한글→가타카나 발음, 기계 번역으로 일본어 검색어를 만들어 함께 검색
  - 구글맵 "공유" 문구를 그대로 붙여넣어도 됨 (안드로이드 앱에서는 짧은 링크 maps.app.goo.gl 도 바로 읽음)
  - (선택) `js/config.js`에 `googlePlacesKey`를 넣으면 구글 장소 검색을 함께 사용
  - 지도 클릭, "＋ 직접 추가"(주소만 입력해도 위치 자동 찾기)
  - 카테고리, 메모, 링크, 주차장 정보, 맛집·카페 메뉴판
- **일자별 일정**: 순서·도착 시간·체류 시간, 이동 수단별 예상 소요시간(도보·자동차·대중교통·택시), 구글맵 길찾기 링크, 근처 주차장 찾기, 그날의 예약 표시
- **경비**: 먹을 메뉴 선택/직접 입력, 입장료·주차비 등 지출, 교통비, 예약 금액 → 일자별·전체 합계와 원화 환산
- **예약 · 티켓 보관함**: 항공권, 숙소, 티켓·입장권, 식당, 교통 패스, 렌터카 등 예약 번호·시간·금액 + **PDF·사진 첨부**
- **번역 · 통역** (`js/translate.js`)
  - 상대 언어를 **일본어 / 영어** 중에서 선택
  - 대화 통역: 🇰🇷 버튼을 누르고 말하면 상대 언어로 번역해 소리 내 읽어주고, 상대 언어 버튼을 누르고 상대가 말하면 한국어로 보여주고 읽어줌
  - "크게 보여주기"로 번역한 문장을 화면 가득 띄워 상대에게 보여주기, 글자로 입력해도 번역
  - 사진 번역: 메뉴판·안내문을 찍으면 일본어·영어 글자를 찾아(Tesseract.js, 기기 안에서 처리) 줄마다 한국어로 번역
  - 음성 인식·읽기는 브라우저 기능이라 크롬(안드로이드·PC)·아이폰 사파리에서 동작, 마이크 권한 필요
  - 번역은 크롬 내장 번역기가 있으면 그걸, 없으면 MyMemory 무료 번역(하루 사용량 제한 있음)을 사용
- **계정 · 친구 · 공유** (Supabase 설정 시)
  - 아이디/비밀번호로 회원가입·로그인, 계정별 여행(일정) 여러 개
  - 친구 아이디로 친구 요청 → 수락
  - 여행에 친구를 초대하면 **함께 편집** (실시간 반영, 동시에 고쳐도 서로의 수정이 합쳐짐)
  - 첨부 파일도 함께 보기
- **로그인 없이도 사용 가능**: 이 기기 브라우저에 저장 (첨부 파일은 IndexedDB). 나중에 로그인하면 계정으로 옮길 수 있어요.

## 휴대폰에 앱으로 설치

- **아이폰**: 사파리로 사이트 열기 → 공유 버튼 → **홈 화면에 추가**
- **안드로이드**: 크롬으로 사이트 열기 → ⋮ 메뉴 → **앱 설치**(또는 홈 화면에 추가)
- 사이트 오른쪽 위 `⋯` → **앱으로 설치하기**에도 방법이 나와요.
- 한 번 열어 둔 화면은 인터넷이 약해도 열려요 (`sw.js`). 지도·번역·공유는 인터넷이 필요해요.

## 안드로이드 앱 (APK)

- 다운로드: https://github.com/minjun000220/TripToOsaka/releases/tag/android-latest → `TripToOsaka.apk`
- `app/` 폴더의 Capacitor 프로젝트를 GitHub Actions(`.github/workflows/android.yml`)가 빌드해 위 페이지에 올립니다.
- 앱은 배포된 사이트(https://triptoosaka.vercel.app)를 불러오므로 **사이트를 고치면 앱도 바로 바뀝니다** (APK 재설치 불필요).
- 앱에서는 음성 인식·읽기를 휴대폰 자체 기능으로 처리합니다 (`@capacitor-community/speech-recognition`, `text-to-speech`).
- APK는 빌드마다 서명 키가 달라서, 새 APK로 바꿀 때는 기존 앱을 지우고 설치해야 합니다.

## 실행

빌드가 필요 없는 정적 사이트입니다.

```bash
python3 -m http.server 8000
```

브라우저에서 http://localhost:8000 접속.

### 배포

지금 사이트는 **Vercel**(https://triptoosaka.vercel.app)에 연결되어 `main`에 푸시하면 자동 배포됩니다.
안드로이드 앱(`app/capacitor.config.json`의 `server.url`)도 이 주소를 불러옵니다.

#### (다른 방법) GitHub Pages

저장소 **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)`** 선택 후 저장하면
`https://<아이디>.github.io/TripToOsaka/` 에서 열립니다.

## 로그인 · 친구 공유 설정 (Supabase, 무료)

로그인·친구·공유·파일 클라우드 저장은 [Supabase](https://supabase.com)를 사용합니다. 한 번만 설정하면 됩니다.

1. supabase.com 가입 → **New project** 만들기 (지역은 `Northeast Asia (Tokyo)` 또는 `Seoul` 추천)
2. 왼쪽 메뉴 **SQL Editor** → 이 저장소의 [`supabase/schema.sql`](supabase/schema.sql) 내용을 전부 붙여넣고 **Run**
3. **Authentication → Sign In / Providers → Email** 에서 **Confirm email 끄기**
   (아이디로 가입하는 방식이라 이메일 인증을 쓰지 않습니다)
4. 대시보드 위쪽 **Connect** 버튼에서 `Project URL`을, **Settings → API Keys** 에서 **Publishable key**(`sb_publishable_…`)를 복사해 [`js/config.js`](js/config.js)에 붙여넣기

   ```js
   window.TRIP_CONFIG = {
     supabaseUrl: 'https://xxxxxxxx.supabase.co',
     supabaseAnonKey: 'sb_publishable_...',
   };
   ```

   > Publishable 키는 공개용이라 저장소에 올려도 됩니다. 데이터는 `schema.sql`의 접근 규칙(RLS)으로 보호돼서
   > 내가 속한 여행만 보고 고칠 수 있어요. **Secret key(`sb_secret_…`)·`service_role` 키는 절대 넣지 마세요.**

5. 커밋·푸시하면 끝. 사이트 오른쪽 위 **로그인 → 회원가입**

무료 요금제 기준 파일 저장 1GB, 파일당 최대 50MB까지 올릴 수 있어요.

## 참고

- 예상 소요시간은 참고용입니다. 정확한 시간은 구간의 "구글맵 길찾기"로 확인하세요.
- 주차장 데이터는 OpenStreetMap 기준이라 요금 정보가 없거나 오래됐을 수 있습니다.
- 지명 번역 사전(약 17MB)은 처음 한 번만 받고 이후엔 브라우저에 캐시됩니다.
- 짧은 구글맵 링크(`maps.app.goo.gl/...`)는 브라우저에서 연 뒤 주소창의 긴 주소를 복사해 붙여넣어 주세요.
- 오픈소스: Leaflet, MapLibre GL, OpenFreeMap, OpenStreetMap, kuromoji.js(Apache-2.0, `vendor/kuromoji`), Supabase, Pretendard
