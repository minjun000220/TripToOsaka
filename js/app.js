/* Trip To Osaka — 오사카 여행 플래너
 * 데이터는 브라우저 localStorage에 저장됩니다. (내보내기/불러오기로 백업·공유)
 */
(() => {
  'use strict';

  // ---------- 상수 ----------
  const STORAGE_KEY = 'tripToOsaka.v1';
  const OSAKA_CENTER = [34.6863, 135.5200];
  const OSAKA_BOUNDS = { west: 135.05, south: 34.35, east: 135.75, north: 34.95 }; // 오사카부 + 주변

  const CATEGORIES = {
    food:     { label: '맛집',   emoji: '🍜', color: '#e2483d' },
    cafe:     { label: '카페',   emoji: '☕', color: '#9c6b3f' },
    shopping: { label: '쇼핑',   emoji: '🛍️', color: '#8e44ad' },
    sight:    { label: '관광',   emoji: '🏯', color: '#2a9d8f' },
    hotel:    { label: '숙소',   emoji: '🏨', color: '#2457a6' },
    etc:      { label: '기타',   emoji: '📍', color: '#6c757d' },
  };

  const MODES = {
    walk:    { label: '🚶 도보',     gmaps: 'walking' },
    car:     { label: '🚗 자동차',   gmaps: 'driving' },
    transit: { label: '🚇 대중교통', gmaps: 'transit' },
    taxi:    { label: '🚕 택시',     gmaps: 'driving' },
  };

  // 예시 장소 (좌표는 대략적인 위치)
  const SAMPLE_PLACES = [
    { name: '도톤보리', category: 'sight', lat: 34.6687, lng: 135.5013, address: '大阪市中央区道頓堀', memo: '글리코 간판, 밤 산책 추천' },
    { name: '구로몬 시장', category: 'food', lat: 34.6655, lng: 135.5065, address: '大阪市中央区日本橋2丁目', memo: '오전~이른 오후 방문 추천' },
    { name: '신사이바시스지 상점가', category: 'shopping', lat: 34.6735, lng: 135.5013, address: '大阪市中央区心斎橋筋', memo: '' },
    { name: '오사카성', category: 'sight', lat: 34.6873, lng: 135.5262, address: '大阪市中央区大阪城1-1', memo: '천수각 입장 마감 시간 확인' },
    { name: '우메다 스카이빌딩', category: 'sight', lat: 34.7053, lng: 135.4896, address: '大阪市北区大淀中1-1-88', memo: '공중정원 전망대 (야경)' },
    { name: '그랜드 프론트 오사카', category: 'shopping', lat: 34.7037, lng: 135.4949, address: '大阪市北区大深町4-1', memo: '' },
    { name: '츠텐카쿠 / 신세카이', category: 'food', lat: 34.6525, lng: 135.5063, address: '大阪市浪速区恵美須東1-18-6', memo: '쿠시카츠 골목' },
    { name: '유니버설 스튜디오 재팬', category: 'sight', lat: 34.6654, lng: 135.4323, address: '大阪市此花区桜島2-1-33', memo: '익스프레스 패스 미리 예매' },
  ];

  // ---------- 상태 ----------
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  function defaultState() {
    return { places: [], days: [{ id: uid(), date: '', title: '1일차', stops: [] }], settings: { krwPerJpy: 9.0 } };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const s = JSON.parse(raw);
      if (!Array.isArray(s.places) || !Array.isArray(s.days)) return defaultState();
      if (s.days.length === 0) s.days.push(defaultState().days[0]);
      s.settings = { krwPerJpy: 9.0, ...(s.settings || {}) };
      return s;
    } catch (e) {
      console.warn('저장 데이터 읽기 실패', e);
      return defaultState();
    }
  }

  let state = loadState();
  const ui = { tab: 'places', dayId: state.days[0].id, filter: 'all', editingId: null, pendingLatLng: null };

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  const placeById = (id) => state.places.find((p) => p.id === id);
  const currentDay = () => state.days.find((d) => d.id === ui.dayId) || state.days[0];

  // ---------- 유틸 ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function haversineKm(a, b) {
    const R = 6371;
    const toRad = (x) => (x * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function fmtMin(min) {
    if (min == null || isNaN(min)) return '-';
    min = Math.round(min);
    if (min < 60) return `${min}분`;
    return `${Math.floor(min / 60)}시간 ${min % 60 ? (min % 60) + '분' : ''}`.trim();
  }

  const MENU_CATS = ['food', 'cafe'];
  const isMenuPlace = (p) => p && MENU_CATS.includes(p.category);
  const yen = (n) => `¥${Math.round(n || 0).toLocaleString('ko-KR')}`;
  const won = (n) => `₩${(Math.round(((n || 0) * (state.settings?.krwPerJpy || 0)) / 100) * 100).toLocaleString('ko-KR')}`;
  const stopCost = (s) => (s.orders || []).reduce((a, o) => a + (+o.price || 0) * (+o.qty || 0), 0);
  const segCost = (s) => +(s.seg?.cost) || 0;
  function dayCosts(day) {
    let food = 0, other = 0, transport = 0;
    day.stops.forEach((s, i) => {
      const c = stopCost(s);
      if (isMenuPlace(placeById(s.placeId))) food += c; else other += c;
      if (i < day.stops.length - 1) transport += segCost(s);
    });
    return { food, other, transport, total: food + other + transport };
  }

  function addMinutes(hhmm, min) {
    if (!hhmm) return '';
    const [h, m] = hhmm.split(':').map(Number);
    const t = (h * 60 + m + Math.round(min)) % (24 * 60);
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }

  function gmapsDirUrl(a, b, mode) {
    return `https://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lng}&destination=${b.lat},${b.lng}&travelmode=${MODES[mode].gmaps}`;
  }
  const gmapsPlaceUrl = (p) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;

  // ---------- 이동시간 추정 ----------
  // 도보·대중교통은 직선거리 기반 추정, 자동차·택시는 OSRM 도로 경로(실패 시 추정치)
  function roughEstimate(a, b, mode) {
    const straight = haversineKm(a, b);
    const road = straight * 1.3; // 도로 우회 계수
    switch (mode) {
      case 'walk': return { km: road, minutes: (road / 4.5) * 60, source: '추정' };
      case 'transit': return { km: road, minutes: (road / 20) * 60 + 10, source: '추정(환승·대기 포함)' };
      default: return { km: road, minutes: (road / 22) * 60 + 3, source: '추정(시내 평균속도)' };
    }
  }

  async function estimateSegment(a, b, mode) {
    if (mode === 'car' || mode === 'taxi') {
      try {
        const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6000);
        const res = await fetch(url, { signal: ctrl.signal });
        clearTimeout(timer);
        const data = await res.json();
        if (data.code === 'Ok' && data.routes && data.routes[0]) {
          const r = data.routes[0];
          // OSRM은 정체를 반영하지 않으므로 시내 혼잡 계수 1.3 적용
          return { km: r.distance / 1000, minutes: (r.duration / 60) * 1.3, source: '도로경로(혼잡 보정)' };
        }
      } catch (e) {
        console.warn('OSRM 경로 조회 실패, 추정치 사용', e);
      }
    }
    return roughEstimate(a, b, mode);
  }

  // stops[i].seg = i번째 장소 → i+1번째 장소로의 이동 정보
  async function refreshSegment(day, i, force = false) {
    const from = placeById(day.stops[i]?.placeId);
    const to = placeById(day.stops[i + 1]?.placeId);
    if (!from || !to) return;
    const stop = day.stops[i];
    stop.seg = stop.seg || { mode: 'walk', minutes: null, km: null, manual: false, note: '', source: '' };
    if (stop.seg.manual && !force) return;
    const key = `${from.id}>${to.id}:${stop.seg.mode}`;
    if (!force && stop.seg.key === key && stop.seg.minutes != null) return;
    const est = await estimateSegment(from, to, stop.seg.mode);
    stop.seg.minutes = Math.round(est.minutes);
    stop.seg.km = Math.round(est.km * 10) / 10;
    stop.seg.source = est.source;
    stop.seg.key = key;
    stop.seg.manual = false;
    save();
    if (ui.tab === 'plan' && currentDay().id === day.id) renderPlan();
  }

  function refreshDaySegments(day) {
    day.stops.forEach((_, i) => {
      if (i < day.stops.length - 1) refreshSegment(day, i);
      else if (day.stops[i].seg) day.stops[i].seg = null; // 마지막 장소는 이동 없음
    });
  }

  // ---------- 지도 ----------
  const map = L.map('map', { zoomControl: false, maxZoom: 19 }).setView(OSAKA_CENTER, 13);
  L.control.zoom({ position: 'bottomright', zoomInTitle: '확대', zoomOutTitle: '축소' }).addTo(map);

  // 베이스 지도: 구글맵 느낌의 깔끔한 벡터 지도(OpenFreeMap) + 지명 한국어 표시.
  // 한국어 이름(name:ko)이 없는 곳은 현지 이름(일본어)으로 표시. WebGL/네트워크 문제 시 래스터 지도로 대체.
  const KO_LABEL = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
  const KR_FONT = "'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif";

  const labelLayers = []; // 이름 라벨을 쓰는 지도 레이어 {id, source, sourceLayer}

  function koreanizeStyle(style) {
    style.layers.forEach((layer) => {
      const tf = layer.layout && layer.layout['text-field'];
      if (!tf) return;
      const str = JSON.stringify(tf);
      // 도로 번호(ref), 건물 번호(housenumber) 라벨은 그대로 둠
      if (!/name/.test(str)) return;
      layer.layout['text-field'] = KO_LABEL;
      labelLayers.push({ id: layer.id, source: layer.source, sourceLayer: layer['source-layer'] });
    });
    return style;
  }

  // ---------- 지도 라벨 자동 한국어 변환 ----------
  // 화면에 보이는 지명(도로·역·가게 등)을 모아 js/ko-labels.js로 변환하고,
  // 결과를 라벨 표현식(match)에 넣어 지도에 반영. 변환 결과는 브라우저에 캐시.
  const LABEL_DICT_KEY = 'tripToOsaka.koNames.v1';
  const LABEL_MODES = {
    ko: '가 한국어',
    both: '가/あ 같이',
    ja: 'あ 원문',
  };

  function setupKoreanLabels(gl) {
    if (!window.KoLabels || !labelLayers.length) return;
    let dict;
    try { dict = new Map(Object.entries(JSON.parse(localStorage.getItem(LABEL_DICT_KEY) || '{}'))); }
    catch { dict = new Map(); }
    const seen = new Set();
    const sources = [...new Map(labelLayers.map((l) => [`${l.source}|${l.sourceLayer}`, l])).values()];
    let mode = state.settings.labelMode || 'ko';
    let loadingToastShown = false;

    const btn = $('#btn-label-mode');
    btn.classList.remove('hidden');
    const updateBtn = () => { btn.textContent = `지명: ${LABEL_MODES[mode]}`; };
    updateBtn();
    btn.addEventListener('click', () => {
      const keys = Object.keys(LABEL_MODES);
      mode = keys[(keys.indexOf(mode) + 1) % keys.length];
      state.settings.labelMode = mode;
      save(); updateBtn(); apply();
    });

    function textExpr() {
      if (mode === 'ja') return ['get', 'name'];
      const pairs = [];
      for (const n of seen) {
        const ko = dict.get(n);
        if (ko && ko !== n) pairs.push(n, mode === 'both' ? `${ko}\n${n}` : ko);
      }
      const byDict = pairs.length ? ['match', ['get', 'name'], ...pairs, ['get', 'name']] : ['get', 'name'];
      return mode === 'both' ? byDict : ['coalesce', ['get', 'name:ko'], byDict];
    }

    function apply() {
      const expr = textExpr();
      labelLayers.forEach(({ id }) => { if (gl.getLayer(id)) gl.setLayoutProperty(id, 'text-field', expr); });
    }

    let saveTimer;
    const persist = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        const entries = [...dict.entries()].slice(-30000);
        try { localStorage.setItem(LABEL_DICT_KEY, JSON.stringify(Object.fromEntries(entries))); } catch { /* 용량 초과 시 무시 */ }
      }, 1000);
    };

    let busy = false, again = false;
    async function collect() {
      if (busy) { again = true; return; }
      busy = true;
      try {
        let changed = false;
        const todo = [];
        for (const { source, sourceLayer } of sources) {
          for (const f of gl.querySourceFeatures(source, sourceLayer ? { sourceLayer } : undefined)) {
            const props = f.properties || {};
            const n = props.name;
            if (!n || seen.has(n) || !KoLabels.isJapanese(n)) continue;
            seen.add(n);
            if (dict.has(n)) changed = true;
            else todo.push([n, props]);
          }
        }
        if (todo.length) {
          if (!KoLabels.ready && todo.some(([n]) => KoLabels.needsTokenizer(n))) {
            if (!loadingToastShown) { toast('지명 번역 사전을 불러오는 중… (처음 한 번만)'); loadingToastShown = true; }
            try { await KoLabels.ensureTokenizer(); } catch (e) { console.warn('번역 사전 로드 실패', e); }
          }
          for (const [n, props] of todo) {
            const ko = KoLabels.translate(n, props);
            if (ko) { dict.set(n, ko); changed = true; }
            else seen.delete(n); // 사전이 없어 실패 → 다음에 다시 시도
          }
          persist();
        }
        if (changed && mode !== 'ja') apply();
      } finally {
        busy = false;
        if (again) { again = false; setTimeout(collect, 50); }
      }
    }

    // 타일이 들어오거나 지도를 움직일 때마다(디바운스) 새 지명 수집
    let collectTimer;
    const schedule = () => { clearTimeout(collectTimer); collectTimer = setTimeout(collect, 300); };
    gl.on('sourcedata', (e) => { if (e.sourceDataType !== 'metadata') schedule(); });
    gl.on('moveend', schedule);
    gl.on('idle', schedule);
  }

  async function setupBaseMap() {
    const fallback = () => {
      L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
        maxZoom: 19, subdomains: 'abcd',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      }).addTo(map);
    };
    try {
      if (!window.maplibregl || !L.maplibreGL) throw new Error('maplibre 미로드');
      const res = await fetch('https://tiles.openfreemap.org/styles/liberty');
      if (!res.ok) throw new Error('style ' + res.status);
      const style = koreanizeStyle(await res.json());
      const glLayer = L.maplibreGL({ style, localIdeographFontFamily: KR_FONT }).addTo(map);
      setupKoreanLabels(glLayer.getMaplibreMap());
      map.attributionControl.addAttribution('<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>');
    } catch (e) {
      console.warn('벡터 지도 로드 실패, 기본 지도로 대체', e);
      fallback();
    }
  }
  setupBaseMap();

  const placeLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const parkingLayer = L.layerGroup().addTo(map);
  const tempLayer = L.layerGroup().addTo(map);
  const markers = new Map();

  // 지도 우측 상단 도구
  const tools = document.createElement('div');
  tools.className = 'map-tools';
  tools.innerHTML = `<button id="btn-label-mode" class="hidden" title="지도 지명 표시 언어">지명: 가 한국어</button><button id="btn-fit">전체 보기</button><button id="btn-clear-parking" class="hidden">주차장 표시 지우기</button>`;
  $('#map').appendChild(tools);
  L.DomEvent.disableClickPropagation(tools);

  function pinIcon(place, { order = null, dim = false } = {}) {
    const c = CATEGORIES[place.category] || CATEGORIES.etc;
    return L.divIcon({
      className: '',
      html: `<div class="pin ${dim ? 'dim' : ''}" style="background:${c.color}"><span>${c.emoji}</span>${order != null ? `<b class="order">${order}</b>` : ''}</div>`,
      iconSize: [32, 32],
      iconAnchor: [4, 32],
      popupAnchor: [12, -30],
    });
  }

  function placePopupHtml(p) {
    const c = CATEGORIES[p.category] || CATEGORIES.etc;
    const parking = p.parking && p.parking.name
      ? `<div>🅿️ ${esc(p.parking.name)}${p.parking.fee ? ` · ${esc(p.parking.fee)}` : ''}</div>` : '';
    return `
      <div class="popup-title">${c.emoji} ${esc(p.name)}</div>
      ${p.address ? `<div>${esc(p.address)}</div>` : ''}
      ${p.memo ? `<div style="color:#666">${esc(p.memo)}</div>` : ''}
      ${parking}
      ${isMenuPlace(p) && p.menu?.length ? `<div style="margin-top:4px">🍽️ ${p.menu.slice(0, 4).map((m) => `${esc(m.name)} ${yen(m.price)}`).join(', ')}${p.menu.length > 4 ? ` 외 ${p.menu.length - 4}개` : ''}</div>` : ''}
      <div class="popup-actions">
        <button data-act="edit" data-id="${p.id}">수정</button>
        <button data-act="add-to-day" data-id="${p.id}" class="ghost">+ ${esc(currentDay().title || '일정')}에 추가</button>
        <button data-act="find-parking" data-id="${p.id}" class="ghost">🅿️ 근처 주차장</button>
        <a href="${gmapsPlaceUrl(p)}" target="_blank" rel="noopener"><button class="ghost" type="button">구글맵</button></a>
      </div>`;
  }

  function renderMap() {
    placeLayer.clearLayers();
    routeLayer.clearLayers();
    markers.clear();

    const planMode = ui.tab === 'plan';
    const day = currentDay();
    const orderMap = new Map();
    if (planMode) day.stops.forEach((s, i) => {
      if (!orderMap.has(s.placeId)) orderMap.set(s.placeId, []);
      orderMap.get(s.placeId).push(i + 1);
    });

    state.places.forEach((p) => {
      if (!planMode && ui.filter !== 'all' && p.category !== ui.filter) return;
      const orders = orderMap.get(p.id);
      const m = L.marker([p.lat, p.lng], {
        icon: pinIcon(p, { order: orders ? orders.join(',') : null, dim: planMode && !orders }),
        zIndexOffset: orders ? 1000 : 0,
      }).bindPopup(() => placePopupHtml(p));
      m.addTo(placeLayer);
      markers.set(p.id, m);
    });

    if (planMode && day.stops.length > 1) {
      for (let i = 0; i < day.stops.length - 1; i++) {
        const a = placeById(day.stops[i].placeId);
        const b = placeById(day.stops[i + 1].placeId);
        if (!a || !b) continue;
        const mode = day.stops[i].seg?.mode || 'walk';
        const style = {
          walk: { color: '#2a9d8f', dashArray: '6 8' },
          car: { color: '#e2483d' },
          taxi: { color: '#f4a261' },
          transit: { color: '#2457a6', dashArray: '12 6' },
        }[mode];
        L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { weight: 4, opacity: 0.8, ...style })
          .bindTooltip(`${MODES[mode].label} ${fmtMin(day.stops[i].seg?.minutes)}`, { sticky: true })
          .addTo(routeLayer);
      }
    }
  }

  function fitToVisible() {
    const day = currentDay();
    let pts;
    if (ui.tab === 'plan' && day.stops.length) {
      pts = day.stops.map((s) => placeById(s.placeId)).filter(Boolean).map((p) => [p.lat, p.lng]);
    } else {
      pts = state.places.map((p) => [p.lat, p.lng]);
    }
    if (pts.length === 0) map.setView(OSAKA_CENTER, 13);
    else if (pts.length === 1) map.setView(pts[0], 16);
    else map.fitBounds(pts, { padding: [40, 40] });
  }

  function focusPlace(id) {
    const p = placeById(id);
    const m = markers.get(id);
    if (!p) return;
    map.setView([p.lat, p.lng], Math.max(map.getZoom(), 16));
    if (m) m.openPopup();
  }

  // 지도 클릭 → 임시 마커 + 저장 버튼
  map.on('click', (e) => {
    tempLayer.clearLayers();
    const { lat, lng } = e.latlng;
    L.marker([lat, lng], { opacity: 0.8 })
      .addTo(tempLayer)
      .bindPopup(`<div class="popup-title">이 위치</div><div class="popup-actions">
        <button data-act="new-at" data-lat="${lat}" data-lng="${lng}">📍 장소로 저장</button>
        <button data-act="parking-at" data-lat="${lat}" data-lng="${lng}" class="ghost">🅿️ 근처 주차장</button></div>`)
      .openPopup();
  });

  // ---------- 주차장 검색 (OpenStreetMap Overpass) ----------
  let parkingTargetId = null;

  async function findParking(lat, lng, targetPlaceId = null) {
    parkingTargetId = targetPlaceId;
    parkingLayer.clearLayers();
    toast('근처 주차장 검색 중…');
    const q = `[out:json][timeout:20];(node["amenity"="parking"](around:600,${lat},${lng});way["amenity"="parking"](around:600,${lat},${lng}););out center 40;`;
    try {
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        body: 'data=' + encodeURIComponent(q),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      const data = await res.json();
      const items = (data.elements || []).map((el) => ({
        lat: el.lat ?? el.center?.lat,
        lng: el.lon ?? el.center?.lon,
        tags: el.tags || {},
      })).filter((x) => x.lat != null);

      if (!items.length) { toast('600m 안에 등록된 주차장이 없어요'); return; }

      items.forEach((it) => {
        const t = it.tags;
        const name = t.name || t['name:ko'] || t['name:en'] || t.operator || '주차장';
        const dist = Math.round(haversineKm({ lat, lng }, it) * 1000);
        const walkMin = Math.max(1, Math.round((dist * 1.3) / 75));
        const details = [
          t.fee === 'no' ? '무료' : t.fee === 'yes' ? '유료' : '',
          t.capacity ? `${t.capacity}대` : '',
          t.parking === 'multi-storey' ? '입체' : t.parking === 'underground' ? '지하' : '',
          t.opening_hours ? `운영 ${t.opening_hours}` : '',
          t.maxheight ? `높이제한 ${t.maxheight}m` : '',
        ].filter(Boolean).join(' · ');
        L.marker([it.lat, it.lng], {
          icon: L.divIcon({ className: '', html: '<div class="parking-pin">P</div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
        }).bindPopup(`
          <div class="popup-title">🅿️ ${esc(name)}</div>
          <div>약 ${dist}m · 도보 ${walkMin}분</div>
          ${details ? `<div style="color:#666">${esc(details)}</div>` : ''}
          <div class="popup-actions">
            ${targetPlaceId ? `<button data-act="set-parking" data-name="${esc(name)}" data-lat="${it.lat}" data-lng="${it.lng}" data-walk="도보 ${walkMin}분" data-note="${esc(details)}">이 주차장으로 지정</button>` : ''}
            <a href="${gmapsPlaceUrl(it)}" target="_blank" rel="noopener"><button class="ghost" type="button">구글맵</button></a>
          </div>`).addTo(parkingLayer);
      });
      $('#btn-clear-parking').classList.remove('hidden');
      map.fitBounds(parkingLayer.getLayers().map((l) => l.getLatLng()).concat([[lat, lng]]), { padding: [40, 40], maxZoom: 17 });
      toast(`주차장 ${items.length}곳을 찾았어요 (OSM 기준, 요금은 현장 확인)`);
    } catch (e) {
      console.error(e);
      toast('주차장 검색에 실패했어요. 잠시 후 다시 시도해주세요.');
    }
  }

  // ---------- 장소 검색 (Nominatim) ----------
  async function searchPlaces(query) {
    const list = $('#search-results');
    list.innerHTML = '<li>검색 중…</li>';
    const b = OSAKA_BOUNDS;
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=ko,ja,en`
      + `&viewbox=${b.west},${b.north},${b.east},${b.south}&bounded=1&q=${encodeURIComponent(query)}`;
    try {
      const res = await fetch(url);
      const data = await res.json();
      if (!data.length) { list.innerHTML = '<li>결과가 없어요. 영어/일본어로도 검색해보세요.</li>'; return; }
      list.innerHTML = data.map((r, i) => `
        <li data-i="${i}"><b>${esc(r.name || r.display_name.split(',')[0])}</b><span>${esc(r.display_name)}</span></li>`).join('');
      list.querySelectorAll('li').forEach((li) => {
        li.addEventListener('click', () => {
          const r = data[+li.dataset.i];
          const lat = +r.lat, lng = +r.lon;
          map.setView([lat, lng], 17);
          tempLayer.clearLayers();
          const name = r.name || r.display_name.split(',')[0];
          L.marker([lat, lng]).addTo(tempLayer).bindPopup(`
            <div class="popup-title">${esc(name)}</div><div style="color:#666">${esc(r.display_name)}</div>
            <div class="popup-actions"><button data-act="new-at" data-lat="${lat}" data-lng="${lng}"
              data-name="${esc(name)}" data-address="${esc(r.display_name)}" data-cat="${guessCategory(r)}">📍 장소로 저장</button></div>`).openPopup();
        });
      });
    } catch (e) {
      console.error(e);
      list.innerHTML = '<li>검색에 실패했어요. 잠시 후 다시 시도해주세요.</li>';
    }
  }

  function guessCategory(r) {
    const t = `${r.category}:${r.type}`;
    if (/restaurant|fast_food|food_court|bar|pub/.test(t)) return 'food';
    if (/cafe|ice_cream|bakery/.test(t)) return 'cafe';
    if (/shop|mall|department|marketplace/.test(t)) return 'shopping';
    if (/hotel|hostel|guest_house|apartment/.test(t)) return 'hotel';
    if (/tourism|attraction|museum|castle|historic|theme_park|viewpoint|park/.test(t)) return 'sight';
    return 'etc';
  }

  // ---------- 장소 다이얼로그 ----------
  const dlg = $('#place-dialog');
  const form = $('#place-form');
  $('#place-category').innerHTML = Object.entries(CATEGORIES).map(([k, c]) => `<option value="${k}">${c.emoji} ${c.label}</option>`).join('');

  function openPlaceDialog(place, preset = {}) {
    ui.editingId = place ? place.id : null;
    const p = place || { name: preset.name || '', category: preset.category || 'food', address: preset.address || '', memo: '', url: '', parking: {}, lat: preset.lat, lng: preset.lng };
    ui.pendingLatLng = { lat: p.lat, lng: p.lng };
    $('#place-dialog-title').textContent = place ? '장소 수정' : '장소 저장';
    form.name.value = p.name;
    form.category.value = p.category;
    form.address.value = p.address || '';
    form.memo.value = p.memo || '';
    form.url.value = p.url || '';
    const pk = p.parking || {};
    form.parkingName.value = pk.name || '';
    form.parkingFee.value = pk.fee || '';
    form.parkingWalk.value = pk.walk || '';
    form.parkingNote.value = pk.note || '';
    form.parkingLat.value = pk.lat ?? '';
    form.parkingLng.value = pk.lng ?? '';
    renderMenuRows(p.menu || []);
    toggleMenuFieldset();
    $('#place-coords').textContent = `좌표: ${(+p.lat).toFixed(5)}, ${(+p.lng).toFixed(5)}`;
    $('#btn-place-delete').classList.toggle('hidden', !place);
    dlg.showModal();
    form.name.focus();
  }

  // 메뉴 편집 (맛집·카페)
  function menuRowHtml(m = {}) {
    return `<div class="menu-row" data-id="${esc(m.id || uid())}">
      <input class="m-name" placeholder="메뉴 이름" value="${esc(m.name || '')}" />
      <input class="m-price" type="number" min="0" step="10" placeholder="가격(¥)" value="${m.price ?? ''}" />
      <button type="button" class="icon" data-menu-del title="삭제">✕</button></div>`;
  }
  function renderMenuRows(menu) {
    $('#menu-rows').innerHTML = menu.map(menuRowHtml).join('');
  }
  function readMenuRows() {
    return [...document.querySelectorAll('#menu-rows .menu-row')].map((row) => ({
      id: row.dataset.id,
      name: $('.m-name', row).value.trim(),
      price: +$('.m-price', row).value || 0,
    })).filter((m) => m.name);
  }
  function toggleMenuFieldset() {
    $('#menu-fieldset').classList.toggle('hidden', !MENU_CATS.includes(form.category.value));
  }
  form.category.addEventListener('change', toggleMenuFieldset);
  $('#btn-menu-add').addEventListener('click', () => {
    $('#menu-rows').insertAdjacentHTML('beforeend', menuRowHtml());
    $('#menu-rows .menu-row:last-child .m-name').focus();
  });
  $('#menu-rows').addEventListener('click', (e) => {
    if (e.target.closest('[data-menu-del]')) e.target.closest('.menu-row').remove();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = {
      name: form.name.value.trim(),
      category: form.category.value,
      address: form.address.value.trim(),
      memo: form.memo.value.trim(),
      url: form.url.value.trim(),
      parking: {
        name: form.parkingName.value.trim(),
        fee: form.parkingFee.value.trim(),
        walk: form.parkingWalk.value.trim(),
        note: form.parkingNote.value.trim(),
        lat: form.parkingLat.value ? +form.parkingLat.value : null,
        lng: form.parkingLng.value ? +form.parkingLng.value : null,
      },
      menu: readMenuRows(),
    };
    if (!data.name) return;
    if (ui.editingId) {
      Object.assign(placeById(ui.editingId), data);
      toast('수정했어요');
    } else {
      state.places.push({ id: uid(), ...data, lat: ui.pendingLatLng.lat, lng: ui.pendingLatLng.lng, createdAt: Date.now() });
      tempLayer.clearLayers();
      toast(`'${data.name}' 저장 완료`);
    }
    save();
    dlg.close();
    renderAll();
  });

  $('#btn-place-cancel').addEventListener('click', () => dlg.close());
  $('#btn-place-delete').addEventListener('click', () => {
    const p = placeById(ui.editingId);
    if (!p) return;
    const used = state.days.some((d) => d.stops.some((s) => s.placeId === p.id));
    if (!confirm(`'${p.name}'을(를) 삭제할까요?${used ? '\n일정에 포함된 항목도 함께 삭제됩니다.' : ''}`)) return;
    deletePlace(p.id);
    dlg.close();
  });

  function deletePlace(id) {
    state.places = state.places.filter((p) => p.id !== id);
    state.days.forEach((d) => {
      d.stops = d.stops.filter((s) => s.placeId !== id);
      d.stops.forEach((s) => { if (s.seg) s.seg.key = null; });
      refreshDaySegments(d);
    });
    save();
    renderAll();
  }

  // ---------- 장소 탭 ----------
  function renderPlaces() {
    const filters = [['all', '전체']].concat(Object.entries(CATEGORIES).map(([k, c]) => [k, `${c.emoji} ${c.label}`]));
    $('#category-filter').innerHTML = filters.map(([k, l]) => {
      const n = k === 'all' ? state.places.length : state.places.filter((p) => p.category === k).length;
      return `<button class="chip ${ui.filter === k ? 'active' : ''}" data-filter="${k}">${l} ${n}</button>`;
    }).join('');

    const items = state.places.filter((p) => ui.filter === 'all' || p.category === ui.filter);
    $('#place-empty').classList.toggle('hidden', state.places.length > 0);
    $('#place-list').innerHTML = items.map((p) => {
      const c = CATEGORIES[p.category] || CATEGORIES.etc;
      const dayNames = state.days.filter((d) => d.stops.some((s) => s.placeId === p.id)).map((d) => d.title);
      return `
        <li class="place-item" data-id="${p.id}">
          <div class="emoji">${c.emoji}</div>
          <div class="info">
            <div class="name">${esc(p.name)}</div>
            <div class="sub">${esc(p.memo || p.address || '')}</div>
            <div class="badges">
              ${dayNames.map((n) => `<span class="badge">${esc(n)}</span>`).join('')}
              ${p.parking?.name ? `<span class="badge parking">🅿️ ${esc(p.parking.name)}</span>` : ''}
              ${isMenuPlace(p) && p.menu?.length ? `<span class="badge menu">🍽️ 메뉴 ${p.menu.length}개</span>` : ''}
            </div>
          </div>
          <div class="actions">
            <button class="icon" data-act="add-to-day" data-id="${p.id}" title="현재 선택된 일차에 추가">＋</button>
            <button class="icon" data-act="edit" data-id="${p.id}" title="수정">✎</button>
          </div>
        </li>`;
    }).join('');
  }

  // ---------- 일정 탭 ----------
  function addToDay(placeId, day = currentDay()) {
    day.stops.push({ id: uid(), placeId, time: '', stay: 60, seg: null });
    const i = day.stops.length - 2;
    if (i >= 0) {
      // 이전 구간 이동수단 기본값: 직선 1.2km 이하면 도보, 아니면 대중교통
      const a = placeById(day.stops[i].placeId), b = placeById(placeId);
      const near = a && b && haversineKm(a, b) <= 1.2;
      day.stops[i].seg = { mode: near ? 'walk' : 'transit', minutes: null, km: null, manual: false, note: '', source: '' };
      refreshSegment(day, i);
    }
    save();
    toast(`${day.title}에 '${placeById(placeId)?.name}' 추가`);
    renderAll();
  }

  function computeTimes(day) {
    // 시작 시간이 입력된 장소부터 체류시간+이동시간을 더해 도착 예상시간 계산
    const result = [];
    let clock = '';
    day.stops.forEach((s, i) => {
      const arrive = s.time || clock;
      result.push({ arrive, auto: !s.time && !!clock });
      if (arrive) {
        const travel = i < day.stops.length - 1 ? (s.seg?.minutes || 0) : 0;
        clock = addMinutes(arrive, (+s.stay || 0) + travel);
      } else clock = '';
    });
    return result;
  }

  function renderDayTabs() {
    $('#day-tabs').innerHTML = state.days.map((d) => `
      <button class="day-tab ${d.id === currentDay().id ? 'active' : ''}" data-day="${d.id}">
        ${esc(d.title)}${d.date ? ` <small>${esc(d.date.slice(5).replace('-', '/'))}</small>` : ''}
      </button>`).join('');
  }

  // 장소별 주문/지출: 맛집·카페는 메뉴 선택 + 직접 입력, 그 외는 직접 입력(입장료·쇼핑 등)
  function ordersHtml(p, s, i) {
    const orders = s.orders || [];
    const menuPlace = isMenuPlace(p);
    const menu = p.menu || [];
    const rows = orders.map((o, k) => `
      <div class="order-row">
        <span class="o-name">${esc(o.name)}</span>
        <span class="o-price">${yen(o.price)}</span>
        <span class="qty">
          <button class="icon" data-act="order-dec" data-i="${i}" data-k="${k}">−</button>
          <b>${o.qty}</b>
          <button class="icon" data-act="order-inc" data-i="${i}" data-k="${k}">＋</button>
        </span>
        <span class="o-sum">${yen(o.price * o.qty)}</span>
        <button class="icon" data-act="order-del" data-i="${i}" data-k="${k}" title="삭제">✕</button>
      </div>`).join('');
    const total = stopCost(s);
    return `
      <details class="orders" ${orders.length || s._open ? 'open' : ''} data-i="${i}">
        <summary>${menuPlace ? '🍽️ 먹을 메뉴' : '🎟️ 지출'}${orders.length ? ` · <b>${yen(total)}</b> <span class="krw">≈ ${won(total)}</span>` : ' <span class="seg-info">추가하기</span>'}</summary>
        ${rows}
        ${menuPlace ? `
          <select data-field="pick-menu" data-i="${i}" class="pick-menu">
            ${menu.length ? `<option value="">+ 메뉴판에서 고르기…</option>${menu.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} · ${yen(m.price)}</option>`).join('')}`
              : '<option value="">메뉴판이 비어 있어요 (아래에 직접 입력하거나 장소 수정에서 등록)</option>'}
          </select>` : ''}
        <div class="order-add">
          <input class="oa-name" data-i="${i}" placeholder="${menuPlace ? '메뉴 직접 입력' : '항목 (입장료, 주차비, 쇼핑…)'}" />
          <input class="oa-price" data-i="${i}" type="number" min="0" step="10" placeholder="¥" />
          <input class="oa-qty" data-i="${i}" type="number" min="1" value="1" title="수량" />
          <button class="small" data-act="order-add" data-i="${i}">추가</button>
        </div>
        ${menuPlace ? `<label class="save-menu"><input type="checkbox" class="oa-save" data-i="${i}" checked /> 직접 입력한 메뉴를 이 가게 메뉴판에도 저장</label>` : ''}
      </details>`;
  }

  function renderPlan() {
    renderDayTabs();
    const day = currentDay();
    const times = computeTimes(day);
    const travelTotal = day.stops.slice(0, -1).reduce((acc, s) => acc + (s.seg?.minutes || 0), 0);
    const byMode = {};
    day.stops.slice(0, -1).forEach((s) => {
      if (!s.seg) return;
      byMode[s.seg.mode] = (byMode[s.seg.mode] || 0) + (s.seg.minutes || 0);
    });
    const cost = dayCosts(day);
    const tripTotal = state.days.reduce((a, d) => a + dayCosts(d).total, 0);
    const used = new Set(day.stops.map((s) => s.placeId));
    const options = state.places
      .slice().sort((a, b) => (used.has(a.id) - used.has(b.id)) || a.name.localeCompare(b.name, 'ko'))
      .map((p) => `<option value="${p.id}">${CATEGORIES[p.category]?.emoji || ''} ${esc(p.name)}${used.has(p.id) ? ' (추가됨)' : ''}</option>`).join('');

    let html = `
      <div class="day-head">
        <input type="text" id="day-title" value="${esc(day.title)}" placeholder="일차 이름" />
        <input type="date" id="day-date" value="${esc(day.date)}" />
        <button class="icon" id="btn-del-day" title="이 일차 삭제">🗑</button>
      </div>
      <div class="day-summary">
        장소 <b>${day.stops.length}</b>곳 · 총 이동 <b>${fmtMin(travelTotal)}</b>
        ${Object.entries(byMode).map(([m, v]) => ` · ${MODES[m].label} ${fmtMin(v)}`).join('')}
        ${times.length && times[times.length - 1].arrive ? ` · 마지막 장소 도착 ${times[times.length - 1].arrive}` : ''}
      </div>
      <div class="cost-summary">
        <div class="cost-main">💴 이 날 예상 경비 <b>${yen(cost.total)}</b> <span class="krw">≈ ${won(cost.total)}</span></div>
        <div class="cost-break">🍽️ 식비 ${yen(cost.food)} · 🚇 교통비 ${yen(cost.transport)} · 🎟️ 기타 ${yen(cost.other)}</div>
        <div class="cost-break">전체 여행 경비 <b>${yen(tripTotal)}</b> ≈ ${won(tripTotal)}
          · 환율 ¥100 = ₩<input type="number" id="krw-rate" min="0" step="1" value="${Math.round((state.settings.krwPerJpy || 0) * 100)}" /></div>
      </div>
      <div class="add-stop">
        <select id="add-stop-select">${options ? `<option value="">+ 저장한 장소 추가…</option>${options}` : '<option value="">먼저 장소 탭에서 장소를 저장하세요</option>'}</select>
      </div>`;

    day.stops.forEach((s, i) => {
      const p = placeById(s.placeId);
      if (!p) return;
      const c = CATEGORIES[p.category] || CATEGORIES.etc;
      const t = times[i];
      const prevMode = i > 0 ? day.stops[i - 1].seg?.mode : null;
      const arrivingByCar = prevMode === 'car';
      const pk = p.parking || {};
      let parkingHtml = '';
      if (arrivingByCar) {
        parkingHtml = pk.name
          ? `<div class="parking-info">🅿️ <b>${esc(pk.name)}</b>${pk.fee ? ` · ${esc(pk.fee)}` : ''}${pk.walk ? ` · ${esc(pk.walk)}` : ''}${pk.note ? `<br>${esc(pk.note)}` : ''}</div>`
          : `<div class="parking-info missing">🅿️ 주차장 정보가 없어요 · <a href="#" data-act="find-parking" data-id="${p.id}">근처 주차장 찾기</a></div>`;
      }
      html += `
        <div class="stop" data-i="${i}">
          <div class="num" style="background:${c.color}">${i + 1}</div>
          <div class="body">
            <div class="title" data-act="focus" data-id="${p.id}">${c.emoji} ${esc(p.name)}</div>
            ${p.memo ? `<div class="meta">${esc(p.memo)}</div>` : ''}
            <div class="time-row">
              도착 <input type="time" data-field="time" data-i="${i}" value="${esc(s.time || '')}" ${t.auto ? `placeholder="${t.arrive}"` : ''} />
              ${t.auto ? `<span class="seg-info">예상 ${t.arrive}</span>` : ''}
              체류 <input type="number" min="0" step="10" data-field="stay" data-i="${i}" value="${s.stay ?? 60}" />분
            </div>
            ${parkingHtml}
            ${ordersHtml(p, s, i)}
          </div>
          <div class="ctrl">
            <button class="icon" data-act="up" data-i="${i}" title="위로" ${i === 0 ? 'disabled' : ''}>▲</button>
            <button class="icon" data-act="down" data-i="${i}" title="아래로" ${i === day.stops.length - 1 ? 'disabled' : ''}>▼</button>
            <button class="icon" data-act="remove" data-i="${i}" title="일정에서 빼기">✕</button>
          </div>
        </div>`;

      if (i < day.stops.length - 1) {
        const next = placeById(day.stops[i + 1].placeId);
        const seg = s.seg || { mode: 'walk' };
        html += `
          <div class="segment">
            <div class="seg-row">
              <select data-field="mode" data-i="${i}">
                ${Object.entries(MODES).map(([k, m]) => `<option value="${k}" ${seg.mode === k ? 'selected' : ''}>${m.label}</option>`).join('')}
              </select>
              <input type="number" min="0" data-field="minutes" data-i="${i}" value="${seg.minutes ?? ''}" placeholder="…" />분
              ${seg.km != null ? `<span class="seg-info">${seg.km}km</span>` : ''}
              ${seg.manual ? '<span class="manual">직접입력</span>' : seg.source ? `<span class="seg-info">(${esc(seg.source)})</span>` : ''}
              <button class="icon" data-act="recalc" data-i="${i}" title="자동 계산">↻</button>
              ${next ? `<a href="${gmapsDirUrl(p, next, seg.mode)}" target="_blank" rel="noopener">구글맵 길찾기 ↗</a>` : ''}
            </div>
            <div class="seg-row" style="margin-top:4px">
              <input class="seg-note" data-field="note" data-i="${i}" value="${esc(seg.note || '')}" placeholder="메모 (예: 미도스지선 난바→우메다)" />
              <span class="seg-cost">교통비 ¥<input type="number" min="0" step="10" data-field="segcost" data-i="${i}" value="${seg.cost || ''}" placeholder="0" /></span>
            </div>
          </div>`;
      }
    });

    if (!day.stops.length) html += '<div class="empty">이 날의 일정이 비어 있어요.<br>위에서 장소를 추가하거나, 지도의 장소 팝업에서 “+ 추가”를 눌러주세요.</div>';
    $('#day-detail').innerHTML = html;
  }

  function renderAll() {
    renderPlaces();
    renderPlan();
    renderMap();
  }

  // ---------- 이벤트 ----------
  // 탭 전환
  document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => {
    ui.tab = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b === btn));
    $('#tab-places').classList.toggle('hidden', ui.tab !== 'places');
    $('#tab-plan').classList.toggle('hidden', ui.tab !== 'plan');
    renderAll();
    if (ui.tab === 'plan') fitToVisible();
  }));

  // 검색
  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#search-input').value.trim();
    if (q) searchPlaces(q);
  });

  // 공통 액션 (사이드바 + 지도 팝업)
  // Leaflet 팝업은 클릭 전파를 막으므로 capture 단계에서 처리
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act], [data-filter], [data-day], .place-item');
    if (!el) return;
    const act = el.dataset.act;
    const day = currentDay();

    if (el.dataset.filter) { ui.filter = el.dataset.filter; renderPlaces(); renderMap(); return; }
    if (el.dataset.day) { ui.dayId = el.dataset.day; renderPlan(); renderMap(); fitToVisible(); return; }

    switch (act) {
      case 'edit': e.stopPropagation(); map.closePopup(); openPlaceDialog(placeById(el.dataset.id)); return;
      case 'add-to-day': e.stopPropagation(); map.closePopup(); addToDay(el.dataset.id); return;
      case 'focus': focusPlace(el.dataset.id); return;
      case 'find-parking': {
        e.preventDefault(); e.stopPropagation();
        const p = placeById(el.dataset.id);
        map.closePopup();
        if (p) findParking(p.lat, p.lng, p.id);
        return;
      }
      case 'parking-at': map.closePopup(); findParking(+el.dataset.lat, +el.dataset.lng); return;
      case 'set-parking': {
        const p = placeById(parkingTargetId);
        if (!p) return;
        p.parking = { ...(p.parking || {}), name: el.dataset.name, walk: el.dataset.walk, note: el.dataset.note || p.parking?.note || '', lat: +el.dataset.lat, lng: +el.dataset.lng };
        save();
        map.closePopup();
        toast(`'${p.name}' 주차장 → ${el.dataset.name} (요금은 수정에서 입력)`);
        renderAll();
        return;
      }
      case 'new-at':
        map.closePopup();
        openPlaceDialog(null, { lat: +el.dataset.lat, lng: +el.dataset.lng, name: el.dataset.name, address: el.dataset.address, category: el.dataset.cat });
        return;
      case 'up': case 'down': {
        const i = +el.dataset.i, j = act === 'up' ? i - 1 : i + 1;
        [day.stops[i], day.stops[j]] = [day.stops[j], day.stops[i]];
        // 순서가 바뀌면 이동 구간을 다시 계산 (구간은 출발 장소에 붙어 있으므로 수단만 유지)
        day.stops.forEach((s) => { if (s.seg) { s.seg.key = null; s.seg.manual = false; } });
        normalizeSegs(day);
        save(); renderAll();
        return;
      }
      case 'remove': {
        day.stops.splice(+el.dataset.i, 1);
        day.stops.forEach((s) => { if (s.seg) s.seg.key = null; });
        normalizeSegs(day);
        save(); renderAll();
        return;
      }
      case 'recalc': refreshSegment(day, +el.dataset.i, true); return;
      case 'order-inc': case 'order-dec': case 'order-del': {
        const stop = day.stops[+el.dataset.i];
        const k = +el.dataset.k;
        const o = stop?.orders?.[k];
        if (!o) return;
        if (act === 'order-inc') o.qty += 1;
        else if (act === 'order-dec') o.qty = Math.max(1, o.qty - 1);
        else stop.orders.splice(k, 1);
        stop._open = true;
        save(); renderPlan();
        return;
      }
      case 'order-add': {
        const i = +el.dataset.i;
        const stop = day.stops[i];
        const wrap = el.closest('.orders');
        const name = $('.oa-name', wrap).value.trim();
        const price = Math.max(0, +$('.oa-price', wrap).value || 0);
        const qty = Math.max(1, +$('.oa-qty', wrap).value || 1);
        if (!name) { toast('이름을 입력해주세요'); $('.oa-name', wrap).focus(); return; }
        const p = placeById(stop.placeId);
        let menuId = null;
        const saveBox = $('.oa-save', wrap);
        if (saveBox?.checked && isMenuPlace(p)) {
          p.menu = p.menu || [];
          let m = p.menu.find((x) => x.name === name);
          if (!m) { m = { id: uid(), name, price }; p.menu.push(m); }
          else m.price = price;
          menuId = m.id;
        }
        addOrder(stop, { menuId, name, price, qty });
        save(); renderAll();
        return;
      }
    }

    if (el.classList.contains('place-item')) focusPlace(el.dataset.id);
  }, true);

  function addOrder(stop, { menuId, name, price, qty }) {
    stop.orders = stop.orders || [];
    const same = stop.orders.find((o) => (menuId && o.menuId === menuId) || (o.name === name && o.price === price));
    if (same) { same.qty += qty; same.price = price; }
    else stop.orders.push({ id: uid(), menuId, name, price, qty });
    stop._open = true;
  }

  function normalizeSegs(day) {
    day.stops.forEach((s, i) => {
      if (i < day.stops.length - 1 && !s.seg) s.seg = { mode: 'walk', minutes: null, km: null, manual: false, note: '', source: '' };
    });
    refreshDaySegments(day);
  }

  // 일정 입력 변경
  $('#day-detail').addEventListener('change', (e) => {
    const t = e.target;
    const day = currentDay();
    if (t.id === 'day-title') { day.title = t.value.trim() || day.title; save(); renderAll(); return; }
    if (t.id === 'day-date') { day.date = t.value; save(); renderDayTabs(); return; }
    if (t.id === 'add-stop-select') { if (t.value) addToDay(t.value); return; }
    if (t.id === 'krw-rate') { state.settings.krwPerJpy = Math.max(0, +t.value || 0) / 100; save(); renderPlan(); return; }
    if (t.classList.contains('oa-name') || t.classList.contains('oa-price') || t.classList.contains('oa-qty') || t.classList.contains('oa-save')) return;

    const i = +t.dataset.i;
    const stop = day.stops[i];
    if (!stop) return;
    switch (t.dataset.field) {
      case 'time': stop.time = t.value; break;
      case 'stay': stop.stay = Math.max(0, +t.value || 0); break;
      case 'mode':
        stop.seg.mode = t.value;
        stop.seg.manual = false;
        save();
        refreshSegment(day, i, true);
        renderPlan(); renderMap();
        return;
      case 'minutes':
        stop.seg.minutes = t.value === '' ? null : Math.max(0, +t.value);
        stop.seg.manual = t.value !== '';
        break;
      case 'note': stop.seg.note = t.value; save(); return;
      case 'segcost': stop.seg.cost = Math.max(0, +t.value || 0); break;
      case 'pick-menu': {
        const m = (placeById(stop.placeId)?.menu || []).find((x) => x.id === t.value);
        if (m) addOrder(stop, { menuId: m.id, name: m.name, price: m.price, qty: 1 });
        break;
      }
    }
    save();
    renderPlan();
    renderMap();
  });

  // 직접 입력 칸에서 Enter → 추가
  $('#day-detail').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.closest('.order-add')) return;
    e.preventDefault();
    $('[data-act="order-add"]', e.target.closest('.order-add')).click();
  });

  // 일차 추가/삭제
  $('#btn-add-day').addEventListener('click', () => {
    const last = state.days[state.days.length - 1];
    let date = '';
    if (last?.date) {
      const d = new Date(last.date + 'T00:00:00');
      d.setDate(d.getDate() + 1);
      date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    const day = { id: uid(), date, title: `${state.days.length + 1}일차`, stops: [] };
    state.days.push(day);
    ui.dayId = day.id;
    save(); renderAll();
  });

  $('#day-detail').addEventListener('click', (e) => {
    if (e.target.id !== 'btn-del-day') return;
    if (state.days.length === 1) { toast('최소 1개의 일차가 필요해요'); return; }
    const day = currentDay();
    if (!confirm(`'${day.title}'을(를) 삭제할까요?`)) return;
    state.days = state.days.filter((d) => d.id !== day.id);
    ui.dayId = state.days[0].id;
    save(); renderAll();
  });

  // 지도 도구
  $('#btn-fit').addEventListener('click', fitToVisible);
  $('#btn-clear-parking').addEventListener('click', (e) => {
    parkingLayer.clearLayers();
    e.currentTarget.classList.add('hidden');
  });

  // 예시 데이터
  $('#btn-sample').addEventListener('click', () => {
    SAMPLE_PLACES.forEach((p) => state.places.push({ id: uid(), url: '', parking: {}, createdAt: Date.now(), ...p }));
    save(); renderAll(); fitToVisible();
    toast('예시 장소 8곳을 불러왔어요');
  });

  // 내보내기 / 불러오기
  $('#btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trip-to-osaka-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('#input-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.places) || !Array.isArray(data.days) || !data.days.length) throw new Error('형식 오류');
      if (!confirm('현재 데이터를 불러온 파일로 바꿀까요?')) return;
      state = data;
      ui.dayId = state.days[0].id;
      save(); renderAll(); fitToVisible();
      toast('불러오기 완료');
    } catch (err) {
      toast('올바른 백업 파일이 아니에요');
    } finally {
      e.target.value = '';
    }
  });

  // ---------- 시작 ----------
  renderAll();
  if (state.places.length) fitToVisible();
  state.days.forEach(refreshDaySegments);
})();
