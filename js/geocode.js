/* 장소·주소 검색
 * 여러 검색 엔진을 동시에 사용하고 결과를 합칩니다.
 *  - 국토지리원(GSI) 주소 검색: 일본 주소(大阪市中央区道頓堀1-6-14 등)에 가장 정확
 *  - Photon(OpenStreetMap 기반): 오타·부분 검색에 강하고 가게·건물을 잘 찾음
 *  - Nominatim(OpenStreetMap): 한국어 이름이 등록된 장소
 * 구글맵 링크나 "위도, 경도" 좌표를 붙여넣어도 됩니다.
 */
(function (global) {
  'use strict';

  const OSAKA = { lat: 34.6863, lng: 135.5200 };
  const VIEWBOX = { west: 135.05, south: 34.35, east: 135.75, north: 34.95 };
  const RE_HANGUL = /[가-힣]/;
  const RE_JA = /[぀-ヿ㐀-鿿]/;

  // 한국어로 쓴 오사카 지명 → 일본어 (검색어 보조)
  const KO_TO_JA = [
    ['오사카부', '大阪府'], ['오사카시', '大阪市'], ['사카이시', '堺市'], ['교토', '京都'], ['고베', '神戸'], ['나라', '奈良'],
    ['주오구', '中央区'], ['기타구', '北区'], ['나니와구', '浪速区'], ['덴노지구', '天王寺区'], ['니시구', '西区'],
    ['미나토구', '港区'], ['고노하나구', '此花区'], ['요도가와구', '淀川区'], ['아베노구', '阿倍野区'], ['니시나리구', '西成区'],
    ['후쿠시마구', '福島区'], ['미야코지마구', '都島区'], ['조토구', '城東区'], ['스미요시구', '住吉区'], ['다이쇼구', '大正区'],
    ['도톤보리', '道頓堀'], ['난바', '難波'], ['우메다', '梅田'], ['신사이바시', '心斎橋'], ['닛폰바시', '日本橋'], ['덴노지', '天王寺'],
    ['신세카이', '新世界'], ['쓰텐카쿠', '通天閣'], ['구로몬', '黒門'], ['오사카성', '大阪城'], ['오사카', '大阪'], ['신오사카', '新大阪'],
    ['혼마치', '本町'], ['기타하마', '北浜'], ['덴마', '天満'], ['쓰루하시', '鶴橋'], ['아메리카무라', 'アメリカ村'], ['호젠지', '法善寺'],
    ['나카자키초', '中崎町'], ['우쓰보', '靭'], ['사쿠라지마', '桜島'], ['린쿠', 'りんくう'], ['간사이공항', '関西空港'],
    ['초메', '丁目'], ['역', '駅'], ['시장', '市場'], ['공원', '公園'], ['신사', '神社'],
  ].sort((a, b) => b[0].length - a[0].length);

  function koToJa(q) {
    let out = q;
    for (const [ko, ja] of KO_TO_JA) out = out.split(ko).join(ja);
    return out.replace(/([㐀-鿿])\s+([㐀-鿿])/g, '$1$2');
  }

  const looksLikeAddress = (q) => /[0-9０-９]+(-|－|丁目|番|号)|[都道府県市区町村]|〒|\d{3}-\d{4}|[가-힣]+구\s|초메/.test(q);

  function dist(a, b) {
    const R = 6371000, toRad = (x) => (x * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /** "34.6687, 135.5013" 또는 구글맵 링크에서 좌표 꺼내기 */
  function parseCoords(q) {
    const s = q.trim();
    let m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) // 구글맵 장소 링크 (가장 정확)
      || s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) // 구글맵 화면 중심
      || s.match(/[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i)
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

  const isShortMapLink = (q) => /^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(q.trim());

  async function fetchJson(url, ms = 7000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally { clearTimeout(t); }
  }

  async function gsi(q) {
    if (!RE_JA.test(q)) return [];
    const data = await fetchJson(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(q)}`);
    return (data || []).slice(0, 8).map((r) => ({
      name: r.properties.title, address: r.properties.title,
      lat: r.geometry.coordinates[1], lng: r.geometry.coordinates[0], source: '주소', cat: 'etc',
    }));
  }

  async function photon(q) {
    const data = await fetchJson(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${OSAKA.lat}&lon=${OSAKA.lng}&limit=12`);
    return (data.features || []).filter((f) => (f.properties.countrycode || '').toUpperCase() === 'JP').map((f) => {
      const p = f.properties;
      const addr = [p.state, p.city, p.district, p.locality, p.street, p.housenumber].filter(Boolean).join(' ');
      return {
        name: p.name || [p.street, p.housenumber].filter(Boolean).join(' ') || addr, address: addr,
        lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], source: 'OSM',
        cat: guessCategory(`${p.osm_key}:${p.osm_value}`),
      };
    });
  }

  async function nominatim(q) {
    const b = VIEWBOX;
    const data = await fetchJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&countrycodes=jp&accept-language=ko,ja,en`
      + `&viewbox=${b.west},${b.north},${b.east},${b.south}&q=${encodeURIComponent(q)}`);
    return (data || []).map((r) => ({
      name: r.name || r.display_name.split(',')[0], address: r.display_name,
      lat: +r.lat, lng: +r.lon, source: 'OSM', cat: guessCategory(`${r.category}:${r.type}`),
    }));
  }

  function guessCategory(t) {
    if (/restaurant|fast_food|food_court|bar|pub|izakaya/.test(t)) return 'food';
    if (/cafe|ice_cream|bakery|confectionery/.test(t)) return 'cafe';
    if (/shop|mall|department|marketplace|supermarket/.test(t)) return 'shopping';
    if (/hotel|hostel|guest_house|apartment|motel/.test(t)) return 'hotel';
    if (/tourism|attraction|museum|castle|historic|theme_park|viewpoint|park|temple|shrine|place_of_worship|zoo|aquarium/.test(t)) return 'sight';
    return 'etc';
  }

  /** 검색: 결과 배열 [{name, address, lat, lng, source, cat}] 과 안내 메시지 */
  async function search(query) {
    const q = query.trim();
    if (!q) return { results: [] };

    const c = parseCoords(q);
    if (c) return { results: [{ name: c.name || '좌표 위치', address: `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}`, lat: c.lat, lng: c.lng, source: '좌표', cat: 'etc' }] };
    if (isShortMapLink(q)) {
      return { results: [], message: '짧은 구글맵 링크(maps.app.goo.gl)는 바로 읽을 수 없어요. 링크를 브라우저에서 연 뒤 주소창의 긴 주소를 복사해 붙여넣거나, 구글맵에서 장소를 길게 눌러 나오는 좌표를 붙여넣어 주세요.' };
    }

    const queries = [q];
    if (RE_HANGUL.test(q)) {
      const ja = koToJa(q);
      if (ja !== q) queries.push(ja);
    }
    const jobs = [];
    for (const qq of queries) {
      jobs.push(gsi(qq), photon(qq), nominatim(qq));
    }
    const settled = await Promise.allSettled(jobs);
    const addrFirst = looksLikeAddress(q);
    let all = settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : []));
    const failed = settled.every((s) => s.status === 'rejected');

    // 비슷한 결과 합치기 (이름이 같고 80m 이내)
    const out = [];
    for (const r of all) {
      if (!isFinite(r.lat) || !isFinite(r.lng)) continue;
      const dup = out.find((o) => dist(o, r) < 80 && (o.name === r.name || o.source === r.source));
      if (!dup) out.push(r);
    }
    // 정렬: 오사카 근처 우선, 주소처럼 보이면 주소 검색 결과 우선
    const score = (r) => (dist(r, OSAKA) / 1000) + (r.source === '주소' ? (addrFirst ? -50 : 5) : 0);
    out.sort((a, b) => score(a) - score(b));
    return {
      results: out.slice(0, 12),
      message: failed ? '검색 서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요.' : '',
    };
  }

  global.Geo = { search, parseCoords, koToJa };
})(window);
