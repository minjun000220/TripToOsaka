/* Supabase 연결 정보 (README의 "로그인·공유 설정" 참고)
 * 두 값을 비워 두면 로그인 없이 이 기기에만 저장되는 모드로 동작합니다.
 *
 * supabaseUrl     : Supabase 대시보드 위쪽 [Connect] 버튼 → Project URL  (https://xxxx.supabase.co)
 * supabaseAnonKey : Settings → API Keys → Publishable key (sb_publishable_ 로 시작)
 *                   ※ 옛 anon 키(eyJ… 로 시작)도 동작하지만 2027년 초 지원 종료 예정
 *
 * 공개용 키라서 여기에 넣어 GitHub에 올려도 됩니다.
 * Secret key(sb_secret_…)나 service_role 키는 절대 넣지 마세요.
 */
window.TRIP_CONFIG = {
  supabaseUrl: 'https://ekfevjwxoedwldqkumig.supabase.co',      // 예: 'https://abcdefghijklmnop.supabase.co'
  supabaseAnonKey: 'sb_publishable_Oaj2KKqGDz9s3mPwk0SPPg_FNHjbUfz',  // 예: 'sb_publishable_AbCdEf123...'

  // (선택) 구글 장소 검색 키 — 넣으면 가게 검색이 구글맵 수준으로 정확해져요. 비워 두면 무료 검색만 사용.
  // Google Cloud → Places API (New) 사용 설정 → API 키 만들기 → "웹사이트 제한"에 triptoosaka.vercel.app/* 추가
  googlePlacesKey: '',
};
