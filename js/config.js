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
  supabaseUrl: 'https://supabase.com/dashboard/project/ekfevjwxoedwldqkumig',      // 예: 'https://abcdefghijklmnop.supabase.co'
  supabaseAnonKey: 'sb_publishable_Oaj2KKqGDz9s3mPwk0SPPg_FNHjbUfz',  // 예: 'sb_publishable_AbCdEf123...'
};
