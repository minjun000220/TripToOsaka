/* 일본어 지명 → 한국어 변환기
 *
 * 1) 사전(GLOSSARY): 駅→역, 市場→시장, ホテル→호텔처럼 뜻으로 옮기는 단어와 오사카 고유 지명
 * 2) 형태소 분석(kuromoji.js): 한자 지명의 읽는 법(가타카나)을 구함  예) 道頓堀 → ドウトンボリ
 * 3) 가나 → 한글: 국립국어원 일본어 표기법 기준  예) ドウトンボリ → 도톤보리, ツルハシ → 쓰루하시
 *
 * 모든 변환은 브라우저 안에서 이루어지며 외부 번역 API를 쓰지 않습니다.
 */
(function (global) {
  'use strict';

  // ---------- 가나 → 한글 ----------
  const KANA = {
    'ア': '아', 'イ': '이', 'ウ': '우', 'エ': '에', 'オ': '오',
    'カ': '카', 'キ': '키', 'ク': '쿠', 'ケ': '케', 'コ': '코',
    'サ': '사', 'シ': '시', 'ス': '스', 'セ': '세', 'ソ': '소',
    'タ': '타', 'チ': '치', 'ツ': '쓰', 'テ': '테', 'ト': '토',
    'ナ': '나', 'ニ': '니', 'ヌ': '누', 'ネ': '네', 'ノ': '노',
    'ハ': '하', 'ヒ': '히', 'フ': '후', 'ヘ': '헤', 'ホ': '호',
    'マ': '마', 'ミ': '미', 'ム': '무', 'メ': '메', 'モ': '모',
    'ヤ': '야', 'ユ': '유', 'ヨ': '요',
    'ラ': '라', 'リ': '리', 'ル': '루', 'レ': '레', 'ロ': '로',
    'ワ': '와', 'ヰ': '이', 'ヱ': '에', 'ヲ': '오',
    'ガ': '가', 'ギ': '기', 'グ': '구', 'ゲ': '게', 'ゴ': '고',
    'ザ': '자', 'ジ': '지', 'ズ': '즈', 'ゼ': '제', 'ゾ': '조',
    'ダ': '다', 'ヂ': '지', 'ヅ': '즈', 'デ': '데', 'ド': '도',
    'バ': '바', 'ビ': '비', 'ブ': '부', 'ベ': '베', 'ボ': '보',
    'パ': '파', 'ピ': '피', 'プ': '푸', 'ペ': '페', 'ポ': '포',
    'ヴ': '부',
    'ァ': '아', 'ィ': '이', 'ゥ': '우', 'ェ': '에', 'ォ': '오', 'ャ': '야', 'ュ': '유', 'ョ': '요', 'ヮ': '와',
    'キャ': '캬', 'キュ': '큐', 'キョ': '쿄', 'シャ': '샤', 'シュ': '슈', 'ショ': '쇼',
    'チャ': '차', 'チュ': '추', 'チョ': '초', 'ニャ': '냐', 'ニュ': '뉴', 'ニョ': '뇨',
    'ヒャ': '햐', 'ヒュ': '휴', 'ヒョ': '효', 'ミャ': '먀', 'ミュ': '뮤', 'ミョ': '묘',
    'リャ': '랴', 'リュ': '류', 'リョ': '료', 'ギャ': '갸', 'ギュ': '규', 'ギョ': '교',
    'ジャ': '자', 'ジュ': '주', 'ジョ': '조', 'ヂャ': '자', 'ヂュ': '주', 'ヂョ': '조',
    'ビャ': '뱌', 'ビュ': '뷰', 'ビョ': '뵤', 'ピャ': '퍄', 'ピュ': '퓨', 'ピョ': '표',
    'ファ': '파', 'フィ': '피', 'フェ': '페', 'フォ': '포', 'フュ': '퓨',
    'ティ': '티', 'ディ': '디', 'トゥ': '투', 'ドゥ': '두', 'テュ': '튜', 'デュ': '듀',
    'ウィ': '위', 'ウェ': '웨', 'ウォ': '워', 'シェ': '셰', 'ジェ': '제', 'チェ': '체',
    'ヴァ': '바', 'ヴィ': '비', 'ヴェ': '베', 'ヴォ': '보', 'イェ': '예', 'ツァ': '차',
  };
  // 단어 첫머리에서는 거센소리 대신 예사소리 (표기법: 東京 도쿄, 京都 교토)
  const KANA_INITIAL = {
    'カ': '가', 'キ': '기', 'ク': '구', 'ケ': '게', 'コ': '고',
    'タ': '다', 'チ': '지', 'テ': '데', 'ト': '도',
    'キャ': '갸', 'キュ': '규', 'キョ': '교', 'チャ': '자', 'チュ': '주', 'チョ': '조', 'チェ': '제',
    'ティ': '디', 'トゥ': '두', 'テュ': '듀',
  };

  const HANGUL_BASE = 0xac00;
  const isHangul = (c) => c && c.charCodeAt(0) >= HANGUL_BASE && c.charCodeAt(0) <= 0xd7a3;
  const finalOf = (c) => (c.charCodeAt(0) - HANGUL_BASE) % 28;
  const vowelOf = (c) => Math.floor(((c.charCodeAt(0) - HANGUL_BASE) % 588) / 28);
  const withFinal = (c, t) => String.fromCharCode(c.charCodeAt(0) + t);
  const T_N = 4; // ㄴ
  const T_S = 19; // ㅅ
  const V_O = [8, 12]; // ㅗ ㅛ
  const V_U = [13, 17]; // ㅜ ㅠ

  const hiraToKata = (s) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  const RE_KANA = /[ぁ-ゖァ-ヺー]/;
  const RE_KANJI = /[㐀-䶿一-鿿豈-﫿々〆ヶ]/;
  const RE_JA = /[ぁ-ゖァ-ヺー㐀-䶿一-鿿々〆ヶ]/;
  const RE_ONLY_KANA = /^[ぁ-ゖァ-ヺー・\s]+$/;

  function kanaToHangul(input, initial = true) {
    const s = hiraToKata(input);
    const out = [];
    let first = initial;
    const last = () => out[out.length - 1];
    for (let i = 0; i < s.length;) {
      const ch = s[i];
      const two = s.substr(i, 2);
      if (ch === 'ー' || ch === '〜') { i++; continue; } // 장음 표기 안 함
      if (ch === 'ッ') { // 촉음 → ㅅ 받침
        if (isHangul(last()) && finalOf(last()) === 0) out[out.length - 1] = withFinal(last(), T_S);
        i++; continue;
      }
      if (ch === 'ン') { // 발음 → ㄴ 받침
        if (isHangul(last()) && finalOf(last()) === 0) out[out.length - 1] = withFinal(last(), T_N);
        else out.push('은');
        i++; first = false; continue;
      }
      // 장음 생략: オウ·オオ → 오, ウウ·ユウ → 우·유
      const p = last();
      if (isHangul(p) && finalOf(p) === 0) {
        const v = vowelOf(p);
        const isLong = (ch === 'ウ' && (V_O.includes(v) || V_U.includes(v))) || (ch === 'オ' && V_O.includes(v));
        // ウィ·ウェ·ウォ 같은 두 글자 조합은 장음이 아님
        if (isLong && !(two.length === 2 && KANA[two])) { i++; continue; }
      }
      let syl;
      if (two.length === 2 && KANA[two]) { syl = (first && KANA_INITIAL[two]) || KANA[two]; i += 2; }
      else if (KANA[ch]) { syl = (first && KANA_INITIAL[ch]) || KANA[ch]; i += 1; }
      else { syl = ch; i += 1; out.push(syl); first = /[\s・()（）\-]/.test(ch); continue; }
      out.push(syl);
      first = false;
    }
    return out.join('');
  }

  // ---------- 사전 ----------
  // type: 'word' = 띄어 쓰는 단어, 'suffix' = 앞말에 붙임(이름 끝·공백 앞에서만), 'num' = 숫자 뒤에서만
  // P = 고유 지명(띄우지 않고 붙임, 다른 한자 단어 중간에서는 매칭 안 함)
  const W = 'word', S = 'suffix', N = 'num', P = 'place';
  const GLOSSARY = [
    // 오사카 고유 지명 (형태소 분석기 읽기가 다르거나 관용 표기가 있는 것)
    ['日本橋', '닛폰바시', P], ['堺筋本町', '사카이스지혼마치', P], ['本町', '혼마치', P],
    ['大阪城', '오사카성', P], ['大阪', '오사카', P], ['新大阪', '신오사카', P], ['なんば', '난바', P],
    ['天満', '덴마', P], ['天神橋筋', '덴진바시스지', P], ['十三', '주소', P], ['放出', '하나텐', P],
    ['道頓堀', '도톤보리', P], ['心斎橋', '신사이바시', P], ['通天閣', '쓰텐카쿠', P], ['新世界', '신세카이', P],
    ['梅田', '우메다', P], ['難波', '난바', P], ['天王寺', '덴노지', P], ['阿倍野', '아베노', P],
    ['ユニバーサル・スタジオ・ジャパン', '유니버설 스튜디오 재팬', W], ['海遊館', '가이유칸', P],
    // 시설·일반 명사
    ['商店街', '상점가', W], ['市場', '시장', W], ['公園', '공원', W], ['神社', '신사', W],
    ['病院', '병원', W], ['医院', '의원', W], ['小学校', '초등학교', W], ['中学校', '중학교', W],
    ['高等学校', '고등학교', W], ['高校', '고교', W], ['大学', '대학교', W], ['幼稚園', '유치원', W], ['保育園', '어린이집', W],
    ['郵便局', '우체국', W], ['交番', '파출소', W], ['警察署', '경찰서', W], ['消防署', '소방서', W],
    ['市役所', '시청', W], ['区役所', '구청', W], ['銀行', '은행', W], ['図書館', '도서관', W],
    ['美術館', '미술관', W], ['博物館', '박물관', W], ['水族館', '수족관', W], ['動物園', '동물원', W], ['植物園', '식물원', W],
    ['空港', '공항', W], ['駐車場', '주차장', W], ['駐輪場', '자전거 주차장', W], ['薬局', '약국', W],
    ['百貨店', '백화점', W], ['本店', '본점', S], ['支店', '지점', S], ['温泉', '온천', W], ['体育館', '체육관', W],
    ['競技場', '경기장', W], ['球場', '구장', S], ['墓地', '묘지', W], ['霊園', '묘원', W], ['横丁', '골목', W],
    ['高速道路', '고속도로', W], ['高速', '고속', W], ['自動車道', '자동차도', W], ['国道', '국도', W], ['府道', '부도', W],
    ['交差点', '교차로', W], ['出口', '출구', W], ['入口', '입구', W], ['乗り場', '승강장', W], ['のりば', '승강장', W],
    ['東口', '동쪽 출구', W], ['西口', '서쪽 출구', W], ['南口', '남쪽 출구', W], ['北口', '북쪽 출구', W], ['中央口', '중앙 출구', W],
    ['地下鉄', '지하철', W], ['環状線', '순환선', W], ['本線', '본선', S], ['号線', '호선', N], ['号', '호', N], ['丁目', '초메', N],
    ['駅', '역', S], ['線', '선', S], ['店', '점', S], ['区', '구', S], ['市', '시', S], ['府', '부', S], ['県', '현', S],
    ['城', '성', S], ['ビル', '빌딩', W],
    // 가타카나 외래어·브랜드
    ['ファミリーマート', '패밀리마트', W], ['セブン-イレブン', '세븐일레븐', W], ['セブンイレブン', '세븐일레븐', W],
    ['ローソン', '로손', W], ['ミニストップ', '미니스톱', W], ['スターバックス', '스타벅스', W], ['スターバックスコーヒー', '스타벅스', W],
    ['マクドナルド', '맥도날드', W], ['ドン・キホーテ', '돈키호테', W], ['ドンキホーテ', '돈키호테', W], ['ユニクロ', '유니클로', W],
    ['ダイソー', '다이소', W], ['ミスタードーナツ', '미스터도넛', W], ['ケンタッキーフライドチキン', 'KFC', W], ['ケンタッキー', '켄터키', W],
    ['タイムズ', '타임스', W], ['ドトールコーヒー', '도토루 커피', W], ['ドトール', '도토루', W], ['イオン', '이온', W],
    ['ホテル', '호텔', W], ['センター', '센터', W], ['ビルディング', '빌딩', W], ['タワー', '타워', W], ['モール', '몰', W],
    ['ストア', '스토어', W], ['マート', '마트', W], ['パーク', '파크', W], ['スーパー', '슈퍼', W], ['マーケット', '마켓', W],
    ['ショッピング', '쇼핑', W], ['プラザ', '플라자', W], ['ステーション', '스테이션', W], ['スタジオ', '스튜디오', W],
    ['シティ', '시티', W], ['グランド', '그랜드', W], ['フロント', '프런트', W], ['ガーデン', '가든', W], ['カフェ', '카페', W],
    ['コーヒー', '커피', W], ['レストラン', '레스토랑', W], ['パーキング', '파킹', W], ['コインパーキング', '코인파킹', W],
    ['ゲート', '게이트', W], ['ホール', '홀', W], ['アリーナ', '아레나', W], ['ドーム', '돔', W], ['アウトレット', '아웃렛', W],
    ['ブリッジ', '브리지', W], ['スカイ', '스카이', W], ['ハウス', '하우스', W], ['クリニック', '클리닉', W],
    ['ドラッグストア', '드러그스토어', W], ['マンション', '맨션', W], ['アパート', '아파트', W], ['スクエア', '스퀘어', W],
    ['スポーツ', '스포츠', W], ['ステーキ', '스테이크', W], ['バス', '버스', W], ['ターミナル', '터미널', W], ['タクシー', '택시', W],
    ['グランフロント', '그랜드 프런트', W], ['リバーウォーク', '리버워크', W], ['メトロ', '메트로', W], ['ウィング', '윙', W],
    ['リバー', '리버', W], ['ウォーク', '워크', W], ['ライン', '라인', W], ['ヒルズ', '힐스', W], ['テラス', '테라스', W],
    ['プレイス', '플레이스', W], ['ハンバーガー', '햄버거', W], ['バーガー', '버거', W], ['キッチン', '키친', W],
    ['ベーカリー', '베이커리', W], ['ショップ', '숍', W], ['ストリート', '스트리트', W], ['ロード', '로드', W], ['ポート', '포트', W],
    ['ルクア', '루쿠아', W], ['ヨドバシカメラ', '요도바시카메라', W], ['ヨドバシ', '요도바시', W], ['ビックカメラ', '빅카메라', W],
    ['ロフト', '로프트', W], ['ハンズ', '핸즈', W], ['ライフ', '라이프', W], ['エキスポシティ', '엑스포시티', W],
    ['あべのハルカス', '아베노 하루카스', W], ['なんばパークス', '난바 파크스', W], ['なんばCITY', '난바 시티', W],
    ['阪急', '한큐', P], ['阪神', '한신', P], ['近鉄', '긴테쓰', P], ['南海', '난카이', P], ['京阪', '게이한', P],
  ].sort((a, b) => b[0].length - a[0].length);

  const RE_KATA_CHAR = /[ァ-ヺー]/;
  const RE_BOUNDARY = /[\s・()（）\-－/／,、]/;

  const glossaryStartsAt = (text, i) => GLOSSARY.some(([k, , t]) => t !== P && text.startsWith(k, i));

  function glossaryAt(text, i) {
    for (const [key, ko, type] of GLOSSARY) {
      if (!text.startsWith(key, i)) continue;
      const prev = text[i - 1];
      const next = text[i + key.length];
      const atEnd = next === undefined || RE_BOUNDARY.test(next);
      // 가타카나 단어는 다른 가타카나 단어 중간에서 잘라내지 않음 (バーガー 안의 バー 등)
      if (/^[ァ-ヺー・\-]+$/.test(key) && ((prev && RE_KATA_CHAR.test(prev)) || (next && RE_KATA_CHAR.test(next)))) continue;
      if (type === S && (i === 0 || !atEnd)) continue;
      if (type === P) {
        // 四天王寺 안의 天王寺처럼 더 긴 한자 단어의 일부일 때는 건너뜀
        const prevOk = !prev || !RE_KANJI.test(prev) || '東西南北新'.includes(prev);
        const nextOk = !next || !RE_KANJI.test(next) || '通筋駅線口店前橋川'.includes(next) || glossaryStartsAt(text, i + key.length);
        if (!prevOk || !nextOk) continue;
      }
      if (type === N && !(prev && /[0-9０-９一二三四五六七八九十]/.test(prev))) continue;
      return { key, ko, type };
    }
    return null;
  }

  // ---------- 형태소 분석기 (지연 로딩) ----------
  let tokenizer = null;
  let tokenizerPromise = null;
  let basePath = 'vendor/kuromoji/';

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('script load failed: ' + src));
      document.head.appendChild(s);
    });
  }

  function ensureTokenizer() {
    if (tokenizer) return Promise.resolve(tokenizer);
    if (tokenizerPromise) return tokenizerPromise;
    tokenizerPromise = (async () => {
      if (!global.kuromoji) await loadScript(basePath + 'kuromoji.js');
      tokenizer = await new Promise((resolve, reject) => {
        global.kuromoji.builder({ dicPath: basePath + 'dict/' }).build((err, t) => (err ? reject(err) : resolve(t)));
      });
      return tokenizer;
    })();
    tokenizerPromise.catch(() => { tokenizerPromise = null; });
    return tokenizerPromise;
  }

  // 사전에 없는 일본어 구간 → 한글
  function readSegment(text, initial) {
    if (!RE_JA.test(text)) return text; // 영문·숫자 등은 그대로
    if (!RE_KANJI.test(text)) return kanaToHangul(text, initial);
    if (!tokenizer) return null; // 한자가 있는데 분석기가 아직 없음
    let out = '';
    let first = initial;
    for (const tok of tokenizer.tokenize(text)) {
      const surf = tok.surface_form;
      const g = glossaryAt(surf, 0);
      if (g && g.key === surf) { out += g.type === W ? ` ${g.ko} ` : g.ko; first = false; continue; }
      if (tok.reading && tok.reading !== '*') out += kanaToHangul(tok.reading, first);
      else if (RE_KANA.test(surf) && !RE_KANJI.test(surf)) out += kanaToHangul(surf, first);
      else out += surf; // 읽기를 모르는 한자 등은 원문 유지
      first = RE_BOUNDARY.test(surf.slice(-1));
    }
    return out;
  }

  /**
   * 일본어 이름을 한국어로 변환. 한자가 있는데 분석기가 아직 없으면 null.
   * @param {string} name 원래 이름
   * @param {object} [props] 지도 데이터 속성 (name:ko, name:ja_kana 등)
   */
  function translate(name, props = {}) {
    if (!name) return name;
    if (props['name:ko']) return props['name:ko'];
    if (!RE_JA.test(name)) return name;
    const text = name.normalize('NFKC');

    const parts = [];
    let buf = '';
    let bufStart = 0;
    const flush = () => {
      if (!buf) return true;
      const prev = text[bufStart - 1];
      const r = readSegment(buf, bufStart === 0 || RE_BOUNDARY.test(prev || ''));
      buf = '';
      if (r == null) return false;
      parts.push(r);
      return true;
    };
    for (let i = 0; i < text.length;) {
      const g = glossaryAt(text, i);
      if (g) {
        if (!flush()) return fromKana(name, props);
        if (g.type === S || g.type === N) parts.push('\u0000' + g.ko); // 앞말에 붙임 표시
        else parts.push(g.type === W ? ` ${g.ko} ` : g.ko);
        i += g.key.length;
      } else {
        if (!buf) bufStart = i;
        buf += text[i];
        i += 1;
      }
    }
    if (!flush()) return fromKana(name, props);
    let result = parts.join('')
      .replace(/\s*\u0000/g, '')
      .replace(/・/g, ' ')
      .replace(/([A-Za-z])([가-힣])/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();
    // 분석 후에도 한자가 남았으면, 지도 데이터의 읽기(가나)가 있을 경우 그쪽 사용
    if (RE_KANJI.test(result)) result = fromKana(name, props) || result;
    return result;
  }

  function fromKana(name, props) {
    const kana = props['name:ja_kana'] || props['name:ja-Hira'] || props['name:ja-Kana'];
    return kana ? kanaToHangul(kana).replace(/\s+/g, ' ').trim() : null;
  }

  const needsTokenizer = (name) => RE_KANJI.test(name || '');
  const isJapanese = (name) => RE_JA.test(name || '');

  global.KoLabels = {
    translate, kanaToHangul, ensureTokenizer, needsTokenizer, isJapanese,
    setBasePath: (p) => { basePath = p; },
    get ready() { return !!tokenizer; },
  };
})(window);
