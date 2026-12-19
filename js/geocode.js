/* 장소·주소 검색
 * 여러 검색 엔진을 동시에 사용하고, 검색어와 얼마나 비슷한지로 순위를 매겨 합칩니다.
 *  - 구글 Places (js/config.js 에 googlePlacesKey 가 있을 때만): 가게 검색이 가장 정확
 *  - 국토지리원(GSI) 주소 검색: 일본 주소(大阪市中央区道頓堀1-6-14 등)
 *  - Photon(OpenStreetMap): 가게·건물·역 (간사이 지역 안에서 검색)
 *  - Nominatim(OpenStreetMap): 검색 버튼을 눌렀을 때만 (자동완성 금지 정책)
 * 한국어 검색어는 ① 오사카 지명·가게 사전 ② 한글→가타카나 발음 ③ 기계 번역으로 일본어 검색어를 만들어 함께 찾습니다.
 * 구글맵 링크, 구글맵 "공유" 문구, "위도, 경도" 좌표를 붙여넣어도 됩니다.
 */
(function (global) {
  'use strict';

  const OSAKA = { lat: 34.6863, lng: 135.5200 };
  const KANSAI = { west: 134.85, south: 34.25, east: 136.1, north: 35.15 };
  const RE_HANGUL = /[가-힣]/;
  const RE_JA = /[぀-ヿ㐀-鿿]/;
  const cfg = global.TRIP_CONFIG || {};

  // ---------- 한국어 → 일본어 사전 (오사카 지명·명소·가게·자주 쓰는 말) ----------
  const KO_TO_JA = [
    // 지역·구
    ['오사카부', '大阪府'], ['오사카시', '大阪市'], ['사카이시', '堺市'], ['교토', '京都'], ['고베', '神戸'], ['나라', '奈良'],
    ['주오구', '中央区'], ['기타구', '北区'], ['나니와구', '浪速区'], ['덴노지구', '天王寺区'], ['니시구', '西区'],
    ['미나토구', '港区'], ['고노하나구', '此花区'], ['요도가와구', '淀川区'], ['아베노구', '阿倍野区'], ['니시나리구', '西成区'],
    ['후쿠시마구', '福島区'], ['미야코지마구', '都島区'], ['조토구', '城東区'], ['스미요시구', '住吉区'], ['다이쇼구', '大正区'],
    // 동네·명소 (표기 흔들림 포함)
    ['도톤보리', '道頓堀'], ['도톰보리', '道頓堀'], ['난바', 'なんば'], ['우메다', '梅田'], ['신사이바시스지', '心斎橋筋'], ['신사이바시', '心斎橋'],
    ['닛폰바시', '日本橋'], ['니혼바시', '日本橋'], ['니폰바시', '日本橋'], ['덴노지', '天王寺'], ['텐노지', '天王寺'],
    ['신세카이', '新世界'], ['쓰텐카쿠', '通天閣'], ['츠텐카쿠', '通天閣'], ['구로몬', '黒門'], ['쿠로몬', '黒門'],
    ['오사카성', '大阪城'], ['오사카 성', '大阪城'], ['신오사카', '新大阪'], ['오사카', '大阪'],
    ['혼마치', '本町'], ['기타하마', '北浜'], ['덴마', '天満'], ['텐마', '天満'], ['쓰루하시', '鶴橋'], ['츠루하시', '鶴橋'],
    ['아메리카무라', 'アメリカ村'], ['아메무라', 'アメ村'], ['호젠지', '法善寺'], ['나카자키초', '中崎町'], ['우쓰보', '靭'],
    ['사쿠라지마', '桜島'], ['린쿠', 'りんくう'], ['간사이공항', '関西空港'], ['간사이 공항', '関西空港'], ['간사이국제공항', '関西国際空港'],
    ['에비스바시', '戎橋'], ['센니치마에', '千日前'], ['덴진바시스지', '天神橋筋'], ['텐진바시스지', '天神橋筋'], ['덴진바시', '天神橋'],
    ['신이마미야', '新今宮'], ['교바시', '京橋'], ['요도야바시', '淀屋橋'], ['니시우메다', '西梅田'], ['히가시우메다', '東梅田'],
    ['나가호리바시', '長堀橋'], ['나카노시마', '中之島'], ['벤텐초', '弁天町'], ['오사카코', '大阪港'], ['덴포잔', '天保山'], ['텐포잔', '天保山'],
    ['아베노', '阿倍野'], ['하루카스', 'ハルカス'], ['시텐노지', '四天王寺'], ['스미요시타이샤', '住吉大社'], ['스미요시 타이샤', '住吉大社'],
    ['가이유칸', '海遊館'], ['카이유칸', '海遊館'], ['우메다 스카이빌딩', '梅田スカイビル'], ['우메다스카이빌딩', '梅田スカイビル'], ['공중정원', '空中庭園'],
    ['유니버설 스튜디오 재팬', 'ユニバーサル・スタジオ・ジャパン'], ['유니버설 스튜디오', 'ユニバーサル・スタジオ'], ['유니버셜 스튜디오', 'ユニバーサル・スタジオ'],
    ['유니버설시티', 'ユニバーサルシティ'], ['유니버셜시티', 'ユニバーサルシティ'], ['만박기념공원', '万博記念公園'], ['엑스포시티', 'EXPOCITY'],
    ['미노오', '箕面'], ['아라시야마', '嵐山'], ['기요미즈데라', '清水寺'], ['후시미이나리', '伏見稲荷'], ['나라공원', '奈良公園'],
    ['오사카 주택박물관', '大阪くらしの今昔館'], ['주택박물관', 'くらしの今昔館'], ['난바파크스', 'なんばパークス'], ['난바 파크스', 'なんばパークス'],
    ['난바시티', 'なんばシティ'], ['난바 시티', 'なんばシティ'], ['그랜드 프론트', 'グランフロント'], ['그랜드프론트', 'グランフロント'],
    ['헵파이브', 'HEP FIVE'], ['헵 파이브', 'HEP FIVE'], ['루쿠아', 'ルクア'], ['린쿠 아울렛', 'りんくうプレミアム・アウトレット'],
    // 쇼핑·체인
    ['돈키호테', 'ドン・キホーテ'], ['돈키', 'ドン・キホーテ'], ['다이소', 'ダイソー'], ['유니클로', 'ユニクロ'], ['빅카메라', 'ビックカメラ'],
    ['요도바시', 'ヨドバシ'], ['한큐', '阪急'], ['한신', '阪神'], ['다이마루', '大丸'], ['다카시마야', '高島屋'], ['긴테쓰', '近鉄'], ['긴테츠', '近鉄'],
    ['파르코', 'パルコ'], ['마루이', 'マルイ'], ['로프트', 'ロフト'], ['무인양품', '無印良品'], ['무지', '無印良品'], ['니토리', 'ニトリ'],
    ['마쓰모토키요시', 'マツモトキヨシ'], ['마츠모토키요시', 'マツモトキヨシ'], ['마츠키요', 'マツキヨ'], ['코쿠민', 'コクミン'], ['쓰루하', 'ツルハ'],
    ['포켓몬센터', 'ポケモンセンター'], ['포켓몬 센터', 'ポケモンセンター'], ['닌텐도', 'Nintendo'], ['점프샵', 'ジャンプショップ'], ['애니메이트', 'アニメイト'],
    ['로손', 'ローソン'], ['패밀리마트', 'ファミリーマート'], ['훼미리마트', 'ファミリーマート'], ['세븐일레븐', 'セブン-イレブン'],
    ['스타벅스', 'スターバックス'], ['맥도날드', 'マクドナルド'], ['코메다', 'コメダ珈琲'], ['도토루', 'ドトール'],
    ['이치란', '一蘭'], ['킨류', '金龍'], ['긴류', '金龍'], ['카무쿠라', '神座'], ['앗치치', 'あっちっち'], ['쿠쿠루', 'くくる'],
    ['치보', '千房'], ['미즈노', '美津の'], ['551호라이', '551蓬莱'], ['551 호라이', '551蓬莱'], ['호라이', '蓬莱'], ['리쿠로', 'りくろーおじさん'],
    ['다루마', 'だるま'], ['요시노야', '吉野家'], ['스키야', 'すき家'], ['마쓰야', '松屋'], ['마츠야', '松屋'], ['쿠라스시', 'くら寿司'], ['스시로', 'スシロー'],
    ['겐로쿠스시', '元禄寿司'], ['마루가메', '丸亀製麺'], ['모토무라', 'もと村'], ['홋쿄쿠세이', '北極星'], ['와나카', 'わなか'], ['하루코마', '春駒'],
    ['엔도스시', 'ゑんどう寿司'], ['엔도 스시', 'ゑんどう寿司'], ['글리코', 'グリコ'], ['카니도라쿠', 'かに道楽'], ['게 간판', 'かに道楽'],
    // 자주 쓰는 말
    ['라멘', 'ラーメン'], ['스시', '寿司'], ['초밥', '寿司'], ['타코야키', 'たこ焼'], ['다코야키', 'たこ焼'], ['오코노미야키', 'お好み焼'],
    ['쿠시카츠', '串カツ'], ['구시카쓰', '串カツ'], ['규카츠', '牛かつ'], ['야키니쿠', '焼肉'], ['우동', 'うどん'], ['소바', 'そば'],
    ['이자카야', '居酒屋'], ['카페', 'カフェ'], ['호텔', 'ホテル'], ['주차장', '駐車場'], ['편의점', 'コンビニ'], ['약국', '薬局'], ['드럭스토어', 'ドラッグストア'],
    ['백화점', '百貨店'], ['온천', '温泉'], ['상점가', '商店街'], ['본점', '本店'], ['본관', '本館'], ['신관', '新館'],
    ['초메', '丁目'], ['역', '駅'], ['시장', '市場'], ['공원', '公園'], ['신사', '神社'], ['박물관', '博物館'], ['수족관', '水族館'],
  ].sort((a, b) => b[0].length - a[0].length);

  function koToJa(q) {
    let out = q;
    for (const [ko, ja] of KO_TO_JA) out = out.split(ko).join(ja);
    return out.replace(/\s+/g, ' ').trim();
  }

  // ---------- 한글 → 가타카나 (외래어·가게 이름 발음 추정) ----------
  // 초성: ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ
  const CHO = ['k', 'k', 'n', 't', 't', 'r', 'm', 'b', 'p', 's', 's', '', 'j', 'j', 'ch', 'k', 't', 'p', 'h'];
  const CHO_FIRST_VOICED = ['g', 'k', 'n', 'd', 't', 'r', 'm', 'b', 'p', 's', 's', '', 'j', 'j', 'ch', 'k', 't', 'p', 'h'];
  const CHO_MID = ['g', 'k', 'n', 'd', 't', 'r', 'm', 'b', 'p', 's', 's', '', 'z', 'z', 'ch', 'k', 't', 'p', 'h'];
  // 중성: ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ
  const JUNG = ['a', 'e', 'ya', 'ye', 'o', 'e', 'yo', 'ye', 'o', 'wa', 'we', 'we', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'u', 'i', 'i'];
  // 종성
  const JONG = ['', 'ku', 'ku', 'ku', 'N', 'N', 'N', 'tsu', 'ru', 'ru', 'ru', 'ru', 'ru', 'ru', 'ru', 'ru', 'mu', 'pu', 'pu', 'Q', 'Q', 'N', 'Q', 'Q', 'ku', 'Q', 'pu', 'Q'];
  const KANA = {
    a: 'ア', i: 'イ', u: 'ウ', e: 'エ', o: 'オ', ya: 'ヤ', yu: 'ユ', yo: 'ヨ', wa: 'ワ', wo: 'ウォ', we: 'ウェ', wi: 'ウィ', ye: 'イェ',
    ka: 'カ', ki: 'キ', ku: 'ク', ke: 'ケ', ko: 'コ', kya: 'キャ', kyu: 'キュ', kyo: 'キョ',
    ga: 'ガ', gi: 'ギ', gu: 'グ', ge: 'ゲ', go: 'ゴ', gya: 'ギャ', gyu: 'ギュ', gyo: 'ギョ',
    sa: 'サ', si: 'シ', su: 'ス', se: 'セ', so: 'ソ', sya: 'シャ', syu: 'シュ', syo: 'ショ',
    za: 'ザ', zi: 'ジ', zu: 'ズ', ze: 'ゼ', zo: 'ゾ', zya: 'ジャ', zyu: 'ジュ', zyo: 'ジョ',
    ja: 'ジャ', ji: 'ジ', ju: 'ジュ', je: 'ジェ', jo: 'ジョ', jya: 'ジャ', jyu: 'ジュ', jyo: 'ジョ',
    ta: 'タ', ti: 'ティ', tu: 'ツ', te: 'テ', to: 'ト', tya: 'チャ', tyu: 'チュ', tyo: 'チョ',
    da: 'ダ', di: 'ディ', du: 'ドゥ', de: 'デ', do: 'ド', dya: 'ヂャ', dyu: 'ヂュ', dyo: 'ヂョ',
    cha: 'チャ', chi: 'チ', chu: 'チュ', che: 'チェ', cho: 'チョ', chya: 'チャ', chyu: 'チュ', chyo: 'チョ',
    na: 'ナ', ni: 'ニ', nu: 'ヌ', ne: 'ネ', no: 'ノ', nya: 'ニャ', nyu: 'ニュ', nyo: 'ニョ',
    ha: 'ハ', hi: 'ヒ', hu: 'フ', he: 'ヘ', ho: 'ホ', hya: 'ヒャ', hyu: 'ヒュ', hyo: 'ヒョ',
    ba: 'バ', bi: 'ビ', bu: 'ブ', be: 'ベ', bo: 'ボ', bya: 'ビャ', byu: 'ビュ', byo: 'ビョ',
    pa: 'パ', pi: 'ピ', pu: 'プ', pe: 'ペ', po: 'ポ', pya: 'ピャ', pyu: 'ピュ', pyo: 'ピョ',
    ma: 'マ', mi: 'ミ', mu: 'ム', me: 'メ', mo: 'モ', mya: 'ミャ', myu: 'ミュ', myo: 'ミョ',
    ra: 'ラ', ri: 'リ', ru: 'ル', re: 'レ', ro: 'ロ', rya: 'リャ', ryu: 'リュ', ryo: 'リョ',
    tsu: 'ツ', N: 'ン', Q: 'ッ',
  };
  function hangulToKana(word, voicedStart = false) {
    let out = '';
    [...word].forEach((ch, idx) => {
      const c = ch.charCodeAt(0) - 0xac00;
      if (c < 0 || c > 11171) { out += ch; return; }
      const cho = Math.floor(c / 588), jung = Math.floor((c % 588) / 28), jong = c % 28;
      const cons = idx === 0 ? (voicedStart ? CHO_FIRST_VOICED : CHO)[cho] : CHO_MID[cho];
      const v = JUNG[jung];
      out += KANA[cons + v] || ((cons ? KANA[cons + 'u'] || '' : '') + (KANA[v] || ''));
      if (jong) out += KANA[JONG[jong]] || '';
    });
    // 한국어 표기에서 빠지는 장음: 오/우 뒤 장음은 검색 엔진의 유사 검색에 맡김
    return out;
  }
  // 문장 속 한글 낱말을 가타카나로
  function koToKana(q, voicedStart = false) {
    return q.replace(/[가-힣]+/g, (w) => hangulToKana(w, voicedStart));
  }

  // ---------- 비교용 정규화 ----------
  function norm(s) {
    return String(s || '').normalize('NFKC').toLowerCase()
      .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)) // 히라가나 → 가타카나
      .replace(/[\s・·.,'’"\-‐‑–—_/()（）「」『』【】]/g, '')
      .replace(/ー/g, '')
      .replace(/(本館|本店|店)$/, '');
  }
  function similarity(name, q) {
    const n = norm(name), v = norm(q);
    if (!n || !v) return 0;
    if (n === v) return 100;
    if (n.startsWith(v)) return 85;
    if (v.startsWith(n) && n.length >= 2) return 70;
    if (n.includes(v)) return 75;
    if (v.includes(n) && n.length >= 2) return 55;
    // 낱말 단위: 검색어 낱말 중 이름에 들어 있는 비율 ("이치란 라멘" → 一蘭 은 맞고 ラーメン 은 없음)
    const words = String(q).split(/\s+/).map(norm).filter((w) => w.length >= 2 || /[㐀-鿿]/.test(w));
    let wordScore = 0;
    if (words.length > 1) {
      const hit = words.filter((w) => n.includes(w)).length;
      if (hit) wordScore = 40 + Math.round(35 * (hit / words.length));
    }
    // 글자 겹침 비율 (2글자 단위)
    const grams = (s) => { const g = new Set(); for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2)); return g; };
    const a = grams(n), b = grams(v);
    if (!a.size || !b.size) return wordScore;
    let hit = 0; b.forEach((x) => { if (a.has(x)) hit += 1; });
    return Math.max(wordScore, Math.round((hit / b.size) * 50));
  }

  const looksLikeAddress = (q) => /[0-9０-９]+(-|－|丁目|番|号)|[都道府県市区町村]\S*[0-9０-９]|〒|\d{3}-\d{4}|초메/.test(q);
  const inKansai = (r) => r.lat > KANSAI.south && r.lat < KANSAI.north && r.lng > KANSAI.west && r.lng < KANSAI.east;

  function dist(a, b) {
    const R = 6371000, toRad = (x) => (x * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // ---------- 좌표 · 구글맵 링크 ----------
  /** "34.6687, 135.5013" 또는 구글맵 링크에서 좌표 꺼내기 */
  function parseCoords(q) {
    const s = q.trim();
    let m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) // 구글맵 장소 링크 (가장 정확)
      || s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) // 구글맵 화면 중심
      || s.match(/[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*\+?(-?\d+\.\d+)/i)
      || s.match(/^(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)$/);
    if (!m) return null;
    const lat = +m[1], lng = +m[2];
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    // 구글맵 링크의 장소 이름
    let name = '';
    const pm = s.match(/\/place\/([^/@?]+)/);
    if (pm) { try { name = decodeURIComponent(pm[1].replace(/\+/g, ' ')); } catch { /* ignore */ } }
    return { lat, lng, name };
  }

  const SHORT_LINK = /(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps)\/\S+/i;

  // 안드로이드 앱에서는 휴대폰이 직접 짧은 링크를 열어 원래 주소를 알아냄 (브라우저는 보안상 불가)
  async function expandShortLink(url) {
    const C = global.Capacitor;
    if (!C || !C.isNativePlatform || !C.isNativePlatform()) return null;
    try {
      const http = C.registerPlugin('CapacitorHttp');
      const res = await http.request({ url: url.startsWith('http') ? url : 'https://' + url, method: 'GET', responseType: 'text' });
      const body = typeof res.data === 'string' ? res.data : '';
      return res.url && res.url !== url ? res.url + ' ' + body.slice(0, 20000) : body.slice(0, 20000);
    } catch (e) {
      console.warn('짧은 링크 열기 실패', e);
      return null;
    }
  }

  // 구글맵 "공유" 문구: "가게 이름\n주소\nhttps://maps.app.goo.gl/..." → 이름·주소 꺼내기
  function shareTextParts(q) {
    const lines = q.replace(new RegExp(SHORT_LINK.source, 'gi'), '\n').split(/\n+/).map((l) => l.trim()).filter((l) => l && !/^https?:/.test(l));
    return lines;
  }

  // ---------- 검색 엔진 ----------
  async function fetchJson(url, opts = {}, ms = 7000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally { clearTimeout(t); }
  }

  async function gsi(q) {
    if (!RE_JA.test(q)) return [];
    const data = await fetchJson(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(q)}`);
    return (data || []).slice(0, 6).map((r) => ({
      name: r.properties.title, address: r.properties.title,
      lat: r.geometry.coordinates[1], lng: r.geometry.coordinates[0], source: '주소', cat: 'etc', kind: 'address',
    }));
  }

  const OSM_POI = /^(amenity|shop|tourism|leisure|historic|railway|aeroway|building|office|craft|public_transport)$/;
  async function photon(q) {
    const b = KANSAI;
    const data = await fetchJson(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${OSAKA.lat}&lon=${OSAKA.lng}`
      + `&bbox=${b.west},${b.south},${b.east},${b.north}&limit=15`);
    return (data.features || []).map((f) => {
      const p = f.properties;
      const addr = [p.city, p.district, p.locality, p.street, p.housenumber].filter(Boolean).join(' ');
      return {
        name: p.name || [p.street, p.housenumber].filter(Boolean).join(' ') || addr, address: addr || p.state || '',
        lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], source: 'OSM',
        cat: guessCategory(`${p.osm_key}:${p.osm_value}`), kind: OSM_POI.test(p.osm_key) ? 'poi' : 'area',
      };
    });
  }

  async function nominatim(q) {
    const b = KANSAI;
    const data = await fetchJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&countrycodes=jp&accept-language=ko,ja,en`
      + `&viewbox=${b.west},${b.north},${b.east},${b.south}&bounded=1&namedetails=1&q=${encodeURIComponent(q)}`);
    return (data || []).map((r) => ({
      name: (r.namedetails && (r.namedetails.name || r.namedetails['name:ja'])) || r.name || r.display_name.split(',')[0],
      nameKo: r.namedetails && r.namedetails['name:ko'],
      address: r.display_name.split(',').slice(1, 5).join(',').trim(),
      lat: +r.lat, lng: +r.lon, source: 'OSM', cat: guessCategory(`${r.category}:${r.type}`), kind: r.category === 'place' || r.category === 'boundary' || r.category === 'highway' ? 'area' : 'poi',
    }));
  }

  // 구글 Places (새 API) — 키가 있을 때만
  async function google(q) {
    if (!cfg.googlePlacesKey) return [];
    const data = await fetchJson('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': cfg.googlePlacesKey,
        'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location,places.primaryType,places.types,places.googleMapsUri',
      },
      body: JSON.stringify({
        textQuery: q, languageCode: 'ko', regionCode: 'JP', pageSize: 10,
        locationBias: { circle: { center: { latitude: OSAKA.lat, longitude: OSAKA.lng }, radius: 50000 } },
      }),
    }, 8000);
    return (data.places || []).map((p) => ({
      name: p.displayName && p.displayName.text, address: (p.formattedAddress || '').replace(/^일본\s*/, ''),
      lat: p.location.latitude, lng: p.location.longitude, source: '구글', url: p.googleMapsUri,
      cat: guessCategory((p.types || []).join(' ')), kind: 'poi', trusted: true,
    }));
  }

  function guessCategory(t) {
    if (/restaurant|fast_food|food_court|bar\b|pub|izakaya|ramen|sushi|meal|food/.test(t)) return 'food';
    if (/cafe|coffee|ice_cream|bakery|confectionery|dessert/.test(t)) return 'cafe';
    if (/shop|store|mall|department|marketplace|supermarket/.test(t)) return 'shopping';
    if (/hotel|hostel|guest_house|apartment|motel|lodging/.test(t)) return 'hotel';
    if (/tourism|attraction|museum|castle|historic|theme_park|amusement|viewpoint|park|temple|shrine|place_of_worship|zoo|aquarium|tourist/.test(t)) return 'sight';
    return 'etc';
  }

  // 기계 번역으로 만든 일본어 검색어 (검색 버튼을 눌렀을 때만)
  async function machineJa(q) {
    if (!global.Translate) return null;
    try {
      const out = await Promise.race([global.Translate.translate(q, 'ko', 'ja', { ai: false }), new Promise((r) => setTimeout(() => r(null), 3000))]);
      return out && RE_JA.test(out) ? out.replace(/[。、．]$/, '').trim() : null;
    } catch { return null; }
  }

  // ---------- 검색 ----------
  /**
   * @param {string} query
   * @param {{live?: boolean}} opts live: 입력 중 자동완성 (가벼운 검색만)
   * @returns {Promise<{results: Array, message?: string}>}
   */
  async function search(query, opts = {}) {
    let q = query.trim();
    if (!q) return { results: [] };
    const live = !!opts.live;

    const c = parseCoords(q);
    if (c) return { results: [{ name: c.name || '좌표 위치', address: `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}`, lat: c.lat, lng: c.lng, source: '좌표', cat: 'etc' }] };

    if (SHORT_LINK.test(q)) {
      if (live) return { results: [] };
      const link = q.match(SHORT_LINK)[0];
      const expanded = await expandShortLink(link);
      const c2 = expanded && parseCoords(expanded);
      if (c2) {
        return { results: [{ name: c2.name || shareTextParts(q)[0] || '구글맵 장소', address: shareTextParts(q)[1] || `${c2.lat.toFixed(6)}, ${c2.lng.toFixed(6)}`, lat: c2.lat, lng: c2.lng, source: '구글맵', cat: 'etc' }] };
      }
      const parts = shareTextParts(q);
      if (!parts.length) {
        return { results: [], message: '짧은 구글맵 링크(maps.app.goo.gl)는 바로 읽을 수 없어요. 구글맵에서 "공유"를 눌렀을 때 나오는 문구 전체(가게 이름·주소 포함)를 붙여넣거나, 장소 이름이나 주소로 검색해주세요.' };
      }
      // 공유 문구의 주소(일본어) → 이름 순으로 검색
      q = parts.find((l) => looksLikeAddress(l) && RE_JA.test(l)) || parts.join(' ');
    }

    // 검색어 만들기
    const variants = new Set([q]);
    if (RE_HANGUL.test(q)) {
      const ja = koToJa(q);
      if (ja !== q) variants.add(ja);
      // 사전으로 다 못 바꾼 한글은 가타카나 발음으로 추정
      if (RE_HANGUL.test(ja)) {
        variants.add(koToKana(ja));
        if (!live) variants.add(koToKana(ja, true));
      }
    }
    const list = [...variants].slice(0, live ? 3 : 4);

    const jobs = [];
    const mt = !live && RE_HANGUL.test(q) ? machineJa(q) : Promise.resolve(null);
    list.forEach((v) => {
      jobs.push(photon(v), gsi(v));
      if (!live && v === list[0]) jobs.push(nominatim(v));
    });
    if (!live || cfg.googlePlacesKey) jobs.push(google(q));
    // 기계 번역 결과로도 한 번 더
    jobs.push(mt.then((ja) => {
      if (!ja || variants.has(ja)) return [];
      variants.add(ja);
      return Promise.allSettled([photon(ja), gsi(ja)]).then((s) => s.flatMap((x) => (x.status === 'fulfilled' ? x.value : [])));
    }));

    const settled = await Promise.allSettled(jobs);
    const all = settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : []));
    const failed = settled.filter((s) => s.status === 'rejected').length >= settled.length - 1 && !all.length;

    // 점수: 검색어(여러 형태) 중 가장 비슷한 것 + 장소 종류 + 거리
    const addrFirst = looksLikeAddress(q);
    const vs = [...variants];
    all.forEach((r) => {
      let sim = Math.max(...vs.map((v) => similarity(r.name, v)), r.nameKo ? similarity(r.nameKo, q) : 0);
      if (r.kind === 'address') sim = Math.max(sim, addrFirst ? 90 : 0);
      if (r.trusted) sim = Math.max(sim, 60); // 구글은 별명·번역 이름도 알아서 찾아줌
      r.sim = sim;
      const dKm = dist(r, OSAKA) / 1000;
      r.score = sim
        + (r.trusted ? 25 : 0)
        + (r.kind === 'poi' ? 8 : 0)
        + (r.kind === 'address' && !addrFirst ? -15 : 0)
        - Math.min(dKm, 80) * 0.25
        - (inKansai(r) ? 0 : 40);
    });

    // 비슷한 결과 합치기 (100m 이내 & 이름 비슷 → 점수 높은 쪽)
    all.sort((a, b) => b.score - a.score);
    const out = [];
    for (const r of all) {
      if (!r.name || !isFinite(r.lat) || !isFinite(r.lng)) continue;
      const dup = out.find((o) => dist(o, r) < 100 && (norm(o.name) === norm(r.name) || similarity(o.name, r.name) >= 70));
      if (dup) continue;
      out.push(r);
    }
    // 검색어와 관련 없는 결과는 빼기. 관련 있는 게 하나도 없으면 비슷한 것 몇 개만
    let filtered = out.filter((r) => r.sim >= 30);
    if (!filtered.length) filtered = out.filter((r) => r.sim >= 15).slice(0, 3);

    // 한국어 이름 붙이기
    filtered.forEach((r) => {
      if (r.nameKo || RE_HANGUL.test(r.name)) return;
      try {
        const ko = global.KoLabels && global.KoLabels.translate(r.name);
        if (ko && ko !== r.name && RE_HANGUL.test(ko)) r.nameKo = ko;
      } catch { /* ignore */ }
    });

    return {
      results: filtered.slice(0, live ? 7 : 12),
      message: failed ? '검색 서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요.' : '',
    };
  }

  /** 일본 주소 → 좌표 (국토지리원). 못 찾으면 null */
  async function geocodeAddress(addr) {
    const q = String(addr || '').replace(/^〒?\s*\d{3}-?\d{4}\s*/, '').replace(/^日本[、,\s]*/, '').trim();
    if (!q || !RE_JA.test(q)) return null;
    const r = (await gsi(q))[0];
    return r ? { lat: r.lat, lng: r.lng } : null;
  }

  global.Geo = { search, parseCoords, koToJa, koToKana, similarity, geocodeAddress };
})(window);
