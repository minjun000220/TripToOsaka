/* Trip To Osaka — 오사카 여행 플래너
 * 데이터는 브라우저 localStorage에 저장됩니다. (내보내기/불러오기로 백업·공유)
 */
(() => {
  'use strict';

  // ---------- 상수 ----------
  const STORAGE_KEY = 'tripToOsaka.v1';
  const OSAKA_CENTER = [34.6863, 135.5200];
  // 안드로이드 앱(Capacitor) 안에서 실행 중인지
  const IS_APP = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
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
    return { places: [], days: [{ id: uid(), date: '', title: '1일차', stops: [] }], bookings: [], settings: { krwPerJpy: 9.0 } };
  }

  // 저장 데이터의 모양을 맞춤 (옛 버전 데이터·클라우드 데이터 공통)
  function normalizeState(s) {
    if (!s || typeof s !== 'object') return defaultState();
    s.places = Array.isArray(s.places) ? s.places : [];
    s.days = Array.isArray(s.days) && s.days.length ? s.days : defaultState().days;
    s.bookings = Array.isArray(s.bookings) ? s.bookings : [];
    s.settings = { krwPerJpy: 9.0, ...(s.settings || {}) };
    return s;
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? normalizeState(JSON.parse(raw)) : defaultState();
    } catch (e) {
      console.warn('저장 데이터 읽기 실패', e);
      return defaultState();
    }
  }

  let state = loadLocalState();
  const ui = { tab: 'places', dayId: state.days[0].id, filter: 'all', bookingFilter: 'all', editingId: null, pendingLatLng: null };

  // 저장 위치: 로그인 전에는 이 기기(localStorage), 로그인 후에는 선택한 여행(클라우드)
  const sync = {
    mode: 'local', tripId: null, title: '', ownerId: null, role: null, version: 0, base: null,
    timer: null, saving: false, dirty: false, status: 'saved', unsubscribe: null, trips: [], members: [],
  };

  function save() {
    if (sync.mode === 'cloud') {
      localStorage.setItem(`tripToOsaka.cloudCache.${sync.tripId}`, JSON.stringify(state));
      scheduleCloudSave();
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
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
  tools.innerHTML = `<button id="btn-label-mode" class="hidden" title="지도 지명 표시 언어">지명: 가 한국어</button><button id="btn-fit">${ic('expand')}전체 보기</button><button id="btn-ai-near" title="지금 보고 있는 곳 주변의 유명한 맛집·카페·볼거리">✨ 주변 추천</button><button id="btn-clear-parking" class="hidden">주차장 표시 지우기</button>`;
  $('#map').appendChild(tools);
  L.DomEvent.disableClickPropagation(tools);
  // 내 위치 버튼 (오른쪽 아래, 확대·축소 버튼 위)
  const locateCtl = L.control({ position: 'bottomright' });
  locateCtl.onAdd = () => {
    const d = L.DomUtil.create('div', 'leaflet-bar locate-ctl');
    d.innerHTML = '<a href="#" id="btn-locate" role="button" title="내 위치" aria-label="내 위치"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="8"/></svg></a>';
    L.DomEvent.disableClickPropagation(d);
    L.DomEvent.on(d.firstChild, 'click', (e) => { L.DomEvent.preventDefault(e); startLocate(); });
    return d;
  };
  locateCtl.addTo(map);
  L.control.scale({ position: 'bottomleft', imperial: false, maxWidth: 110 }).addTo(map);

  // ---------- 패널이 가리지 않는 지도 영역 ----------
  const panelEl = $('#panel');
  const isMobile = () => window.matchMedia('(max-width: 760px)').matches;
  function mapPad() {
    const r = panelEl.getBoundingClientRect();
    if (isMobile()) return { tl: L.point(16, 64), br: L.point(16, (parseFloat(panelEl.style.height) || r.height) + 16) };
    return { tl: L.point(r.right + 24, 72), br: L.point(24, 24) };
  }
  // 패널을 뺀 나머지 영역의 가운데에 오도록 이동
  function centerOn(latlng, zoom) {
    const { tl, br } = mapPad();
    const offset = tl.subtract(br).divideBy(2);
    const target = map.project(latlng, zoom).subtract(offset);
    map.setView(map.unproject(target, zoom), zoom);
  }
  function fitPadded(pts, opts = {}) {
    const { tl, br } = mapPad();
    map.fitBounds(pts, { paddingTopLeft: tl, paddingBottomRight: br, ...opts });
  }

  // ---------- 모바일: 끌어서 크기 조절하는 아래 시트 ----------
  const SHEET = { peek: () => 132, half: () => window.innerHeight * 0.52, full: () => window.innerHeight - 56 };
  function setSheet(mode, animate = true) {
    if (!isMobile()) { panelEl.style.height = ''; document.documentElement.style.removeProperty('--sheet-h'); return; }
    panelEl.dataset.sheet = mode;
    panelEl.classList.toggle('no-anim', !animate);
    const h = Math.round(SHEET[mode]());
    panelEl.style.height = h + 'px';
    document.documentElement.style.setProperty('--sheet-h', h + 'px');
  }
  (function setupSheet() {
    const handle = $('#sheet-handle');
    let startY = 0, startH = 0, dragging = false, moved = false;
    const down = (e) => {
      if (!isMobile()) return;
      if (e.target.closest('button, input, select, a, label')) return;
      dragging = true; moved = false; startY = e.clientY; startH = panelEl.getBoundingClientRect().height;
      panelEl.classList.add('no-anim');
    };
    const move = (e) => {
      if (!dragging) return;
      const dy = e.clientY - startY;
      if (Math.abs(dy) > 4) moved = true;
      const h = Math.min(SHEET.full(), Math.max(SHEET.peek(), startH - dy));
      panelEl.style.height = h + 'px';
      document.documentElement.style.setProperty('--sheet-h', h + 'px');
    };
    const up = () => {
      if (!dragging) return;
      dragging = false;
      const h = panelEl.getBoundingClientRect().height;
      if (!moved) { setSheet(panelEl.dataset.sheet === 'full' ? 'half' : panelEl.dataset.sheet === 'half' ? 'full' : 'half'); return; }
      const near = Object.entries(SHEET).map(([k, f]) => [k, Math.abs(f() - h)]).sort((a, b) => a[1] - b[1])[0][0];
      setSheet(near);
    };
    [handle, $('.panel-header')].forEach((el) => el.addEventListener('pointerdown', down));
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('resize', () => setSheet(panelEl.dataset.sheet || 'half', false));
    setSheet('half', false);
  })();
  // 지도를 보여줘야 할 때 시트를 내림
  const peekForMap = () => { if (isMobile() && panelEl.dataset.sheet !== 'peek') setSheet('peek'); };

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
      ${distFromMeHtml(p)}
      ${isMenuPlace(p) && p.menu?.length ? `<div style="margin-top:4px">🍽️ ${p.menu.slice(0, 4).map((m) => `${esc(m.name)} ${yen(m.price)}`).join(', ')}${p.menu.length > 4 ? ` 외 ${p.menu.length - 4}개` : ''}</div>` : ''}
      <div class="popup-actions">
        <button data-act="edit" data-id="${p.id}">수정</button>
        <button data-act="add-to-day" data-id="${p.id}" class="ghost">+ ${esc(currentDay().title || '일정')}에 추가</button>
        <button data-act="find-parking" data-id="${p.id}" class="ghost">🅿️ 근처 주차장</button>
        <a href="${gmapsPlaceUrl(p)}" target="_blank" rel="noopener"><button class="ghost" type="button">구글맵</button></a>
        <button data-act="ai-info" data-id="${p.id}" class="ghost ai">✨ ${isMenuPlace(p) ? '메뉴·가격' : 'AI 정보'}</button>
        <button data-act="ai-recommend" data-lat="${p.lat}" data-lng="${p.lng}" data-name="${esc(p.name)}" class="ghost ai">✨ 주변 추천</button>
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
    if (pts.length === 0) centerOn(OSAKA_CENTER, 13);
    else if (pts.length === 1) centerOn(pts[0], 16);
    else fitPadded(pts);
  }

  function focusPlace(id) {
    const p = placeById(id);
    const m = markers.get(id);
    if (!p) return;
    peekForMap();
    centerOn([p.lat, p.lng], Math.max(map.getZoom(), 16));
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
      peekForMap();
      fitPadded(parkingLayer.getLayers().map((l) => l.getLatLng()).concat([[lat, lng]]), { maxZoom: 17 });
      toast(`주차장 ${items.length}곳을 찾았어요 (OSM 기준, 요금은 현장 확인)`);
    } catch (e) {
      console.error(e);
      toast('주차장 검색에 실패했어요. 잠시 후 다시 시도해주세요.');
    }
  }

  // ---------- 장소 검색 (주소·가게 이름·구글맵 링크·좌표, js/geocode.js + GPT) ----------
  let searchSeq = 0;
  const catOf = (c) => CATEGORIES[c] || CATEGORIES.etc;
  function resultRowHtml(r, key) {
    const c = catOf(r.cat);
    const title = r.nameKo && r.nameKo !== r.name ? `${esc(r.nameKo)} <em>${esc(r.name)}</em>` : esc(r.nameKo || r.name);
    return `<li data-r="${key}"><span class="r-ic" style="background:${c.color}1f">${c.emoji}</span>
      <div class="r-main"><b>${title}</b><span>${esc(r.desc || r.address || '')}</span>${r.desc && r.address ? `<span class="r-addr">${esc(r.address)}</span>` : ''}</div>
      <small class="src ${r.source === 'AI' ? 'ai' : ''}">${esc(r.source === 'AI' ? (r.approx ? 'GPT·대략' : 'GPT') : r.source)}</small></li>`;
  }
  // 검색 결과 하나를 지도에 표시 (저장·AI 정보 버튼)
  function showResultOnMap(r) {
    const name = r.nameKo || r.name;
    peekForMap();
    centerOn([r.lat, r.lng], 17);
    tempLayer.clearLayers();
    L.marker([r.lat, r.lng]).addTo(tempLayer).bindPopup(`
      <div class="popup-title">${esc(name)}</div>${r.nameKo && r.nameKo !== r.name ? `<div style="color:#888;font-size:12px">${esc(r.name)}</div>` : ''}
      ${r.desc ? `<div>${esc(r.desc)}</div>` : ''}<div style="color:#666">${esc(r.address || '')}</div>
      ${r.approx ? '<div style="color:#c47f00;font-size:12px">GPT가 알려준 대략적인 위치예요. 저장 전에 지도에서 확인해주세요.</div>' : ''}
      ${distFromMeHtml(r)}
      <div class="popup-actions"><button data-act="new-at" data-lat="${r.lat}" data-lng="${r.lng}"
        data-name="${esc(name)}" data-address="${esc(r.address || r.name)}" data-cat="${r.cat}">📍 장소로 저장</button>
        <button class="ghost" data-act="ai-info" data-name="${esc(r.name)}" data-name-ko="${esc(r.nameKo || '')}" data-address="${esc(r.address || '')}" data-lat="${r.lat}" data-lng="${r.lng}" data-cat="${r.cat}">✨ AI 정보</button>
        <button class="ghost" data-act="ai-recommend" data-lat="${r.lat}" data-lng="${r.lng}" data-name="${esc(name)}">✨ 주변 추천</button></div>`).openPopup();
  }

  async function searchPlaces(query, { live = false } = {}) {
    const list = $('#search-results');
    const seq = ++searchSeq;
    if (!live || !list.children.length) list.innerHTML = '<li class="searching"><span class="spinner"></span>찾는 중…</li>';
    // GPT 검색 (검색 버튼을 눌렀을 때만, 로그인 필요)
    const aiSt = live ? 'off' : AI.status();
    const ai = { state: aiSt === 'ready' ? 'loading' : aiSt, results: [], error: '' };
    let base = null; // { results, message }
    const render = () => {
      if (seq !== searchSeq || !base) return;
      const { results, message } = base;
      const gmaps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query + (/오사카|大阪|osaka/i.test(query) ? '' : ' 오사카'))}`;
      const isLink = /https?:|goo\.gl|^-?\d+\.\d+\s*[, ]\s*-?\d+\.\d+$/.test(query);
      const gmapsRow = isLink ? '' : `<li class="gmaps-row"><a href="${gmaps}" target="_blank" rel="noopener">구글맵에서 "${esc(query)}" 찾아보기 ↗</a>
        <span>찾은 장소의 링크나 "공유" 문구를 복사해서 위 검색창에 붙여넣으면 저장할 수 있어요</span></li>`;
      let aiHtml = '';
      if (!live && !isLink) {
        if (ai.state === 'loading') aiHtml = '<li class="ai-row searching"><span class="spinner"></span>✨ GPT가 가게·장소를 찾는 중… (10~20초)</li>';
        else if (ai.state === 'done' && ai.results.length) aiHtml = `<li class="ai-head">✨ GPT 검색 결과</li>${ai.results.map((r, i) => resultRowHtml(r, 'a' + i)).join('')}`;
        else if (ai.state === 'done') aiHtml = '<li class="ai-row">✨ GPT도 맞는 장소를 찾지 못했어요</li>';
        else if (ai.state === 'error') aiHtml = `<li class="ai-row">✨ GPT 검색 실패: ${esc(ai.error)}</li>`;
        else if (ai.state === 'login') aiHtml = '<li class="ai-row" data-act="open-account">✨ <u>로그인</u>하면 검색이 안 되는 가게도 GPT가 찾아줘요</li>';
      }
      if (!results.length && !aiHtml) {
        if (live) { list.innerHTML = ''; return; }
        list.innerHTML = `<li class="no-result"><b>${esc(message || '검색 결과가 없어요')}</b><span>· 가게 이름은 일본어로도 검색해 보세요 (예: 一蘭, たこ焼)<br>
          · 일본어 주소(예: 大阪市中央区道頓堀1-6-14)를 붙여넣어도 돼요<br>· 지도를 길게/직접 눌러서 저장할 수도 있어요</span></li>${gmapsRow}`;
        return;
      }
      // GPT 결과가 있으면 위로, 없으면 아래로
      const baseHtml = results.length ? results.map((r, i) => resultRowHtml(r, 'b' + i)).join('')
        : (live ? '' : `<li class="no-result small"><b>${esc(message || '지도 검색 결과가 없어요')}</b></li>`);
      const aiFirst = ai.state === 'done' && ai.results.length && (!results.length || results[0].sim < 70);
      list.innerHTML = (aiFirst ? aiHtml + baseHtml : baseHtml + aiHtml) + (live ? '' : gmapsRow) + '<li class="close-results" data-close-results>검색 결과 닫기</li>';
      list.querySelectorAll('li[data-r]').forEach((li) => li.addEventListener('click', () => {
        const k = li.dataset.r;
        const r = k[0] === 'a' ? ai.results[+k.slice(1)] : results[+k.slice(1)];
        if (r) showResultOnMap(r);
      }));
      list.querySelector('[data-close-results]').addEventListener('click', () => { list.innerHTML = ''; searchSeq++; });
    };
    if (ai.state === 'loading') {
      AI.call('places', { query, near: mePos() || mapCenter() })
        .then((r) => resolveAiPlaces(r.results || []))
        .then((rs) => { ai.state = 'done'; ai.results = rs; })
        .catch((e) => { ai.state = e.login ? 'login' : 'error'; ai.error = e.message; })
        .finally(render);
    }
    base = await Geo.search(query, { live });
    render();
  }

  // GPT 가 알려준 장소의 좌표를 실제 주소 검색으로 바로잡는다
  async function resolveAiPlaces(items) {
    const out = await Promise.all(items.map(async (r) => {
      const gpt = r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null;
      let pos = null;
      if (r.address) {
        const a = await Geo.geocodeAddress(r.address).catch(() => null);
        if (a && (!gpt || haversineKm(a, gpt) < 3)) pos = a;
      }
      if (!pos && r.name) {
        const { results } = await Geo.search(r.name, { live: true }).catch(() => ({ results: [] }));
        const hit = results.find((x) => x.sim >= 60 && (!gpt || haversineKm(x, gpt) < 3));
        if (hit) pos = { lat: hit.lat, lng: hit.lng };
      }
      const approx = !pos;
      pos = pos || gpt;
      if (!pos) return null;
      return { ...r, lat: pos.lat, lng: pos.lng, approx, source: 'AI', cat: r.cat || 'etc', sim: 100 };
    }));
    return out.filter(Boolean);
  }

  // ---------- 내 위치 (GPS) ----------
  const me = { watch: null, pos: null, acc: 0, follow: false, marker: null, circle: null, first: true };
  const mePos = () => (me.pos ? { lat: me.pos.lat, lng: me.pos.lng } : null);
  const mapCenter = () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; };
  function fmtDist(km) { return km < 1 ? `${Math.round(km * 1000)}m` : `${km.toFixed(km < 10 ? 1 : 0)}km`; }
  function distFromMeHtml(p) {
    if (!me.pos || !p || !isFinite(p.lat)) return '';
    const km = haversineKm(me.pos, p);
    return `<div class="popup-dist">📍 내 위치에서 ${fmtDist(km)}${km < 3 ? ` · 도보 약 ${Math.max(1, Math.round(km * 1300 / 75))}분` : ''}</div>`;
  }
  function locateBtnState() {
    const b = $('#btn-locate');
    if (!b) return;
    b.classList.toggle('on', me.watch != null);
    b.classList.toggle('follow', me.watch != null && me.follow);
  }
  function onPosition(p) {
    const { latitude: lat, longitude: lng, accuracy } = p.coords;
    me.pos = { lat, lng }; me.acc = accuracy || 0;
    if (!me.marker) {
      me.circle = L.circle([lat, lng], { radius: me.acc, color: '#2f7cf6', weight: 1, fillColor: '#2f7cf6', fillOpacity: 0.1, interactive: false }).addTo(map);
      me.marker = L.marker([lat, lng], {
        icon: L.divIcon({ className: '', html: '<div class="me-dot"><span></span></div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
        zIndexOffset: 2000, keyboard: false,
      }).addTo(map).bindPopup(() => `<div class="popup-title">📍 내 위치</div><div style="color:#666">정확도 약 ${Math.round(me.acc)}m</div>
        <div class="popup-actions"><button data-act="new-at" data-lat="${me.pos.lat}" data-lng="${me.pos.lng}" data-name="">📍 여기 저장</button>
        <button class="ghost" data-act="ai-recommend" data-lat="${me.pos.lat}" data-lng="${me.pos.lng}" data-name="내 위치">✨ 주변 추천</button>
        <button class="ghost" data-act="parking-at" data-lat="${me.pos.lat}" data-lng="${me.pos.lng}">🅿️ 근처 주차장</button></div>`);
    } else {
      me.marker.setLatLng([lat, lng]);
      me.circle.setLatLng([lat, lng]).setRadius(me.acc);
    }
    if (me.first) {
      me.first = false;
      const inArea = lat > 33.4 && lat < 35.9 && lng > 134 && lng < 136.6;
      if (!inArea) toast('지금은 오사카(간사이) 밖에 있어요. 오사카에 도착하면 현재 위치를 따라가요');
      else toast(`현재 위치 (정확도 약 ${Math.round(me.acc)}m)`);
      if (me.follow) { peekForMap(); centerOn([lat, lng], Math.max(map.getZoom(), 16)); }
    } else if (me.follow) {
      map.panTo([lat, lng], { animate: true });
    }
  }
  function onPositionError(err) {
    const denied = err && err.code === 1;
    toast(denied
      ? (IS_APP ? '위치 권한이 필요해요. 휴대폰 설정 → 애플리케이션 → 오사카 여행 → 권한에서 위치를 허용해주세요'
        : '위치 권한이 꺼져 있어요. 주소창의 자물쇠 아이콘에서 위치를 허용해주세요')
      : '현재 위치를 찾지 못했어요. GPS를 켜고 하늘이 보이는 곳에서 다시 해주세요');
    if (denied || me.first) stopLocate();
  }
  function startLocate() {
    if (!navigator.geolocation) { toast('이 기기는 위치 기능을 지원하지 않아요'); return; }
    if (me.watch != null) {
      // 이미 켜져 있으면: 따라가기 중이면 끄기, 아니면 내 위치로 이동
      if (me.follow && me.pos) { stopLocate(); toast('현재 위치 표시를 껐어요'); return; }
      me.follow = true;
      if (me.pos) { peekForMap(); centerOn([me.pos.lat, me.pos.lng], Math.max(map.getZoom(), 16)); }
      locateBtnState();
      return;
    }
    me.follow = true; me.first = true;
    toast('현재 위치를 찾는 중…');
    me.watch = navigator.geolocation.watchPosition(onPosition, onPositionError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 25000 });
    locateBtnState();
  }
  function stopLocate() {
    if (me.watch != null) navigator.geolocation.clearWatch(me.watch);
    me.watch = null; me.follow = false;
    if (me.marker) { map.removeLayer(me.marker); map.removeLayer(me.circle); }
    me.marker = me.circle = null; me.pos = null;
    locateBtnState();
  }
  map.on('dragstart', () => { if (me.follow) { me.follow = false; locateBtnState(); } });

  // ---------- AI: 가게 정보 · 주변 추천 ----------
  function needAi() {
    const st = AI.status();
    if (st === 'ready') return true;
    if (st === 'login') { toast('로그인하면 AI 기능을 쓸 수 있어요'); openAccountDialog(); }
    else if (st === 'checking') toast('잠시 후 다시 눌러주세요');
    else toast('AI 기능이 아직 설정되지 않았어요');
    return false;
  }
  const aiDlg = $('#ai-dialog');
  const aiBody = $('#ai-body');
  aiDlg.addEventListener('click', (e) => { if (e.target === aiDlg || e.target.closest('[data-ai-close]')) aiDlg.close(); });
  const sourcesHtml = (sources) => (sources && sources.length ? `<div class="ai-sources"><b>참고한 곳</b>${sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || new URL(s.url).hostname)}</a>`).join('')}</div>` : '');
  const aiFoot = (web) => `<p class="hint">✨ GPT가 ${web ? '인터넷에서 찾아 ' : ''}정리한 정보예요. 가격·영업시간은 바뀔 수 있으니 방문 전에 확인하세요.</p>`;
  const aiCache = new Map();

  async function openAiInfo(target, { refresh = false } = {}) {
    if (!needAi()) return;
    const place = target.id ? placeById(target.id) : null;
    const t = place ? { name: place.name, address: place.address, lat: place.lat, lng: place.lng, cat: place.category } : target;
    const key = `${t.name}|${t.address || ''}`;
    aiDlg.dataset.mode = 'info';
    const head = `<div class="ai-dlg-head"><h2>✨ ${esc(target.nameKo || t.name)}</h2><button class="icon-btn" data-ai-close aria-label="닫기">${ic('x')}</button></div>`;
    if (!aiDlg.open) aiDlg.showModal();
    let data = !refresh && (place?.aiInfo?.data || aiCache.get(key));
    if (!data) {
      aiBody.innerHTML = `${head}<div class="ai-loading"><span class="spinner"></span>GPT가 인터넷에서 대표 메뉴·가격·영업시간을 찾는 중… (15~40초)</div>`;
      try {
        data = await AI.call('info', { name: t.name, address: t.address, lat: t.lat, lng: t.lng, category: t.cat });
      } catch (e) {
        if (!aiDlg.open) return;
        aiBody.innerHTML = `${head}<div class="notice">${esc(e.message)}</div>`;
        if (e.login) { aiDlg.close(); openAccountDialog(); }
        return;
      }
      aiCache.set(key, data);
      if (place) { place.aiInfo = { at: Date.now(), data }; save(); }
    }
    if (!aiDlg.open || aiDlg.dataset.mode !== 'info') return;
    const rate = state.settings?.krwPerJpy || 0;
    const facts = [['🕒 영업시간', data.hours], ['🚫 휴무', data.closed], ['💴 예산', data.priceRange], ['📅 예약', data.reservation], ['🚉 가까운 역', data.station], ['⭐ 평점', data.rating]]
      .filter(([, v]) => v);
    const menuPlace = MENU_CATS.includes(data.cat) || MENU_CATS.includes(t.cat);
    aiBody.innerHTML = `${head}
      ${data.nameJa && data.nameJa !== target.nameKo ? `<div class="ai-sub">${esc(data.nameJa)}</div>` : ''}
      ${data.summary ? `<p class="ai-summary">${esc(data.summary)}</p>` : ''}
      ${facts.length ? `<div class="ai-facts">${facts.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>` : ''}
      ${data.menu.length ? `<h3>${menuPlace ? '🍽️ 대표 메뉴 · 가격' : '💴 요금 · 대표 상품'}</h3>
        <ul class="ai-menu">${data.menu.map((m) => `<li><div><b>${esc(m.name)}</b>${m.nameJa && m.nameJa !== m.name ? ` <small lang="ja">${esc(m.nameJa)}</small>` : ''}
          ${m.desc ? `<p>${esc(m.desc)}</p>` : ''}</div>
          <span class="ai-price">${m.price != null ? `${yen(m.price)}${rate ? `<small>≈ ${won(m.price)}</small>` : ''}` : '<small>가격 정보 없음</small>'}</span></li>`).join('')}</ul>` : ''}
      ${data.tips.length ? `<h3>💡 알아두면 좋은 점</h3><ul class="ai-tips">${data.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${sourcesHtml(data.sources)}
      ${aiFoot(data.web)}
      <div class="dialog-actions">
        <button class="secondary small" data-ai="refresh">다시 찾기</button>
        <span class="spacer"></span>
        ${place
          ? (data.menu.some((m) => m.price != null) && menuPlace ? '<button class="primary" data-ai="save-menu">메뉴판에 저장</button>' : '')
          : '<button class="primary" data-ai="save-place">📍 장소로 저장</button>'}
      </div>`;
    aiBody.querySelector('[data-ai="refresh"]').addEventListener('click', () => openAiInfo(target, { refresh: true }));
    aiBody.querySelector('[data-ai="save-menu"]')?.addEventListener('click', () => {
      place.menu = place.menu || [];
      let added = 0;
      data.menu.filter((m) => m.price != null).forEach((m) => {
        const ex = place.menu.find((x) => x.name === m.name);
        if (ex) { if (!ex.price) ex.price = m.price; return; }
        place.menu.push({ id: uid(), name: m.name, price: m.price });
        added++;
      });
      if (!place.memo && data.hours) place.memo = `영업 ${data.hours}${data.closed ? ` · 휴무 ${data.closed}` : ''}`;
      save(); renderAll();
      toast(added ? `메뉴 ${added}개를 메뉴판에 저장했어요` : '이미 메뉴판에 있어요');
      aiDlg.close();
    });
    aiBody.querySelector('[data-ai="save-place"]')?.addEventListener('click', () => {
      aiDlg.close();
      openPlaceDialog(null, {
        lat: t.lat, lng: t.lng, name: target.nameKo || data.nameKo || t.name, address: data.address || t.address,
        category: data.cat !== 'etc' ? data.cat : t.cat,
        memo: [data.hours && `영업 ${data.hours}`, data.closed && `휴무 ${data.closed}`, data.priceRange && `예산 ${data.priceRange}`].filter(Boolean).join(' · '),
        menu: data.menu.filter((m) => m.price != null).map((m) => ({ id: uid(), name: m.name, price: m.price })),
        aiInfo: { at: Date.now(), data },
      });
    });
  }

  const REC_KINDS = [['food', '🍜 맛집'], ['cafe', '☕ 카페'], ['sight', '🏯 볼거리'], ['shopping', '🛍️ 쇼핑'], ['any', '✨ 골고루']];
  let recState = null;
  async function openRecommend({ lat, lng, name = '' }, kind = recState?.kind || 'food') {
    if (!needAi()) return;
    recState = { lat, lng, name, kind, items: [] };
    aiDlg.dataset.mode = 'rec';
    const where = name || '지도 가운데';
    const head = `<div class="ai-dlg-head"><h2>✨ ${esc(where)} 주변 추천</h2><button class="icon-btn" data-ai-close aria-label="닫기">${ic('x')}</button></div>
      <div class="filter-row rec-kinds">${REC_KINDS.map(([k, l]) => `<button class="chip ${k === kind ? 'active' : ''}" data-rec-kind="${k}">${l}</button>`).join('')}</div>`;
    if (!aiDlg.open) aiDlg.showModal();
    aiBody.innerHTML = `${head}<div class="ai-loading"><span class="spinner"></span>GPT가 근처의 유명한 곳을 찾는 중… (15~40초)</div>`;
    const bindKinds = () => aiBody.querySelectorAll('[data-rec-kind]').forEach((b) => b.addEventListener('click', () => openRecommend({ lat, lng, name }, b.dataset.recKind)));
    bindKinds();
    const mine = state.places.filter((p) => haversineKm(p, { lat, lng }) < 1.5).map((p) => p.name).slice(0, 30);
    let r;
    try {
      r = await AI.call('recommend', { lat, lng, kind, place: name, exclude: mine });
    } catch (e) {
      if (recState?.kind !== kind || !aiDlg.open) return;
      aiBody.innerHTML = `${head}<div class="notice">${esc(e.message)}</div>`;
      bindKinds();
      return;
    }
    if (recState?.kind !== kind || recState.lat !== lat || !aiDlg.open) return;
    const items = await resolveAiPlaces(r.items || []);
    items.forEach((it) => { it.dist = haversineKm({ lat, lng }, it); });
    recState.items = items;
    aiBody.innerHTML = `${head}
      ${r.area ? `<div class="ai-sub">📍 ${esc(r.area)}</div>` : ''}
      ${items.length ? `<ol class="rec-list">${items.map((it, i) => {
        const c = catOf(it.cat);
        return `<li>
          <div class="rec-top"><span class="rec-n" style="background:${c.color}">${i + 1}</span>
            <div class="rec-name"><b>${c.emoji} ${esc(it.nameKo || it.name)}</b>${it.nameKo && it.nameKo !== it.name ? `<small lang="ja">${esc(it.name)}</small>` : ''}</div>
            <span class="rec-dist">${fmtDist(it.dist)}</span></div>
          ${it.reason ? `<p>${esc(it.reason)}</p>` : ''}
          <div class="rec-meta">${it.signature ? `<span>⭐ ${esc(it.signature)}</span>` : ''}${it.priceRange ? `<span>💴 ${esc(it.priceRange)}</span>` : ''}${it.hours ? `<span>🕒 ${esc(it.hours)}</span>` : ''}</div>
          <div class="rec-actions">
            <button class="secondary small" data-rec="map" data-i="${i}">지도에서 보기</button>
            <button class="secondary small" data-rec="info" data-i="${i}">✨ 메뉴·가격</button>
            <button class="primary small" data-rec="save" data-i="${i}">저장</button>
          </div></li>`;
      }).join('')}</ol>` : '<div class="notice">근처에서 추천할 곳을 찾지 못했어요. 다른 종류를 골라보세요.</div>'}
      ${sourcesHtml(r.sources)}
      ${aiFoot(r.web)}
      ${items.length ? '<div class="dialog-actions"><span class="spacer"></span><button class="primary" data-rec="all">모두 지도에 표시</button></div>' : ''}`;
    bindKinds();
    aiBody.querySelectorAll('[data-rec]').forEach((b) => b.addEventListener('click', () => {
      const it = items[+b.dataset.i];
      if (b.dataset.rec === 'all') { aiDlg.close(); showRecOnMap(items); return; }
      if (b.dataset.rec === 'map') { aiDlg.close(); showRecOnMap(items, +b.dataset.i); return; }
      if (b.dataset.rec === 'info') { openAiInfo({ name: it.name, nameKo: it.nameKo, address: it.address, lat: it.lat, lng: it.lng, cat: it.cat }); return; }
      if (b.dataset.rec === 'save') {
        aiDlg.close();
        openPlaceDialog(null, { lat: it.lat, lng: it.lng, name: it.nameKo || it.name, address: it.address || it.name, category: it.cat,
          memo: [it.signature && `대표: ${it.signature}`, it.hours && `영업 ${it.hours}`].filter(Boolean).join(' · ') });
      }
    }));
  }
  function showRecOnMap(items, focus = null) {
    tempLayer.clearLayers();
    let target = null;
    items.forEach((it, i) => {
      const c = catOf(it.cat);
      const m = L.marker([it.lat, it.lng], {
        icon: L.divIcon({ className: '', html: `<div class="pin rec" style="background:${c.color}"><span>${c.emoji}</span><b class="order">${i + 1}</b></div>`, iconSize: [32, 32], iconAnchor: [4, 32], popupAnchor: [12, -30] }),
        zIndexOffset: 1500,
      }).addTo(tempLayer).bindPopup(`<div class="popup-title">${c.emoji} ${esc(it.nameKo || it.name)}</div>
        ${it.reason ? `<div>${esc(it.reason)}</div>` : ''}${it.signature ? `<div style="margin-top:3px">⭐ ${esc(it.signature)}</div>` : ''}
        ${it.approx ? '<div style="color:#c47f00;font-size:12px">대략적인 위치예요</div>' : ''}${distFromMeHtml(it)}
        <div class="popup-actions"><button data-act="new-at" data-lat="${it.lat}" data-lng="${it.lng}" data-name="${esc(it.nameKo || it.name)}" data-address="${esc(it.address || it.name)}" data-cat="${it.cat}">📍 장소로 저장</button>
        <button class="ghost" data-act="ai-info" data-name="${esc(it.name)}" data-name-ko="${esc(it.nameKo || '')}" data-address="${esc(it.address || '')}" data-lat="${it.lat}" data-lng="${it.lng}" data-cat="${it.cat}">✨ 메뉴·가격</button></div>`);
      if (i === focus) target = m;
    });
    peekForMap();
    if (target) { centerOn(target.getLatLng(), 17); target.openPopup(); }
    else fitPadded(items.map((it) => [it.lat, it.lng]).concat(recState ? [[recState.lat, recState.lng]] : []), { maxZoom: 17 });
  }
  function recommendHere() {
    if (!needAi()) return;
    const c = mePos() && haversineKm(mePos(), mapCenter()) < 1 ? { ...mePos(), name: '내 위치' } : { ...mapCenter(), name: '' };
    if (!(c.lat > 33.4 && c.lat < 35.9 && c.lng > 134 && c.lng < 136.6)) { toast('오사카 주변 지도를 보면서 눌러주세요'); return; }
    openRecommend(c);
  }

  // ---------- 장소 다이얼로그 ----------
  const dlg = $('#place-dialog');
  const form = $('#place-form');
  $('#place-category').innerHTML = Object.entries(CATEGORIES).map(([k, c]) => `<option value="${k}">${c.emoji} ${c.label}</option>`).join('');

  function openPlaceDialog(place, preset = {}) {
    ui.editingId = place ? place.id : null;
    const p = place || { name: preset.name || '', category: preset.category || 'food', address: preset.address || '', memo: preset.memo || '', url: '', parking: {}, lat: preset.lat, lng: preset.lng, menu: preset.menu || [] };
    ui.pendingAiInfo = place ? null : preset.aiInfo || null;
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
    showPlaceCoords();
    $('#btn-place-delete').classList.toggle('hidden', !place);
    dlg.showModal();
    form.name.focus();
  }

  function showPlaceCoords() {
    const { lat, lng } = ui.pendingLatLng || {};
    $('#place-coords').textContent = isFinite(lat) && lat !== null && lat !== undefined
      ? `📍 위치: ${(+lat).toFixed(5)}, ${(+lng).toFixed(5)}`
      : '📍 위치가 아직 없어요 · 주소를 입력하고 “위치 찾기”를 눌러주세요';
  }

  async function geocodeAddressField() {
    const q = form.address.value.trim() || form.name.value.trim();
    if (!q) { toast('주소나 이름을 먼저 입력해주세요'); return false; }
    const btn = $('#btn-geocode');
    btn.disabled = true; btn.textContent = '찾는 중…';
    try {
      const { results, message } = await Geo.search(q);
      if (!results.length) { toast(message || '위치를 찾지 못했어요. 일본어 주소나 구글맵 링크로 시도해보세요'); return false; }
      const r = results[0];
      ui.pendingLatLng = { lat: r.lat, lng: r.lng };
      if (!form.address.value.trim() || Geo.parseCoords(form.address.value)) form.address.value = r.address;
      showPlaceCoords();
      centerOn([r.lat, r.lng], 17);
      tempLayer.clearLayers();
      L.marker([r.lat, r.lng]).addTo(tempLayer);
      toast(`위치를 찾았어요: ${r.name}`);
      return true;
    } finally {
      btn.disabled = false; btn.textContent = '위치 찾기';
    }
  }
  $('#btn-geocode').addEventListener('click', geocodeAddressField);
  $('#btn-add-manual').addEventListener('click', () => openPlaceDialog(null, {}));
  $('#btn-ai-near').addEventListener('click', recommendHere);
  $('#btn-ai-recommend').addEventListener('click', () => {
    if (!needAi()) return;
    if (mePos() && haversineKm(mePos(), { lat: 34.69, lng: 135.5 }) < 120) openRecommend({ ...mePos(), name: '내 위치' });
    else recommendHere();
  });

  // 메뉴 편집 (맛집·카페)
  function menuRowHtml(m = {}) {
    return `<div class="menu-row" data-id="${esc(m.id || uid())}">
      <input class="m-name" placeholder="메뉴 이름" value="${esc(m.name || '')}" />
      <input class="m-price" type="number" min="0" step="10" placeholder="가격(¥)" value="${m.price ?? ''}" />
      <button type="button" class="icon" data-menu-del title="삭제">${ic('x')}</button></div>`;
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

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const hasLoc = ui.pendingLatLng && isFinite(ui.pendingLatLng.lat) && ui.pendingLatLng.lat !== null;
    if (!ui.editingId && !hasLoc && !(await geocodeAddressField())) return;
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
      state.places.push({ id: uid(), ...data, lat: ui.pendingLatLng.lat, lng: ui.pendingLatLng.lng, createdAt: Date.now(), ...(ui.pendingAiInfo ? { aiInfo: ui.pendingAiInfo } : {}) });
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
          <div class="emoji" style="background:${c.color}1f">${c.emoji}</div>
          <div class="info">
            <div class="name">${esc(p.name)}</div>
            <div class="sub">${esc(p.memo || p.address || '')}</div>
            <div class="badges">
              ${dayNames.map((n) => `<span class="badge">${esc(n)}</span>`).join('')}
              ${p.parking?.name ? `<span class="badge parking">🅿️ ${esc(p.parking.name)}</span>` : ''}
              ${isMenuPlace(p) && p.menu?.length ? `<span class="badge menu">🍽️ 메뉴 ${p.menu.length}개</span>` : ''}
              ${state.bookings.some((b) => b.placeId === p.id) ? '<span class="badge booking">🎫 예약 있음</span>' : ''}
            </div>
          </div>
          <div class="actions">
            <button class="icon" data-act="add-to-day" data-id="${p.id}" title="현재 선택된 일차에 추가">${ic('plus')}</button>
            <button class="icon" data-act="edit" data-id="${p.id}" title="수정">${ic('pencil')}</button>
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
          <button class="icon" data-act="order-inc" data-i="${i}" data-k="${k}">${ic('plus')}</button>
        </span>
        <span class="o-sum">${yen(o.price * o.qty)}</span>
        <button class="icon" data-act="order-del" data-i="${i}" data-k="${k}" title="삭제">${ic('x')}</button>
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
    const tripYen = state.days.reduce((a, d) => a + dayCosts(d).total, 0);
    const bookingKrw = bookingsTotalKrw();
    const tripKrw = tripYen * (state.settings.krwPerJpy || 0) + bookingKrw;
    const lastArrive = times.length ? times[times.length - 1].arrive : '';
    const todaysBookings = day.date ? state.bookings.filter((b) => b.date === day.date || (b.endDate === day.date && b.type === 'hotel'))
      .sort((a, b) => (a.time || '').localeCompare(b.time || '')) : [];
    const used = new Set(day.stops.map((s) => s.placeId));
    const options = state.places
      .slice().sort((a, b) => (used.has(a.id) - used.has(b.id)) || a.name.localeCompare(b.name, 'ko'))
      .map((p) => `<option value="${p.id}">${CATEGORIES[p.category]?.emoji || ''} ${esc(p.name)}${used.has(p.id) ? ' (추가됨)' : ''}</option>`).join('');

    let html = `
      <div class="day-head">
        <input type="text" id="day-title" value="${esc(day.title)}" placeholder="일차 이름" />
        <input type="date" id="day-date" value="${esc(day.date)}" />
        <button class="icon" id="btn-del-day" title="이 일차 삭제">${ic('trash')}</button>
      </div>
      <div class="summary-cards">
        <div class="summary-card">
          <div class="summary-label">🚶 이동 · 장소 ${day.stops.length}곳</div>
          <div class="summary-value">${fmtMin(travelTotal)}</div>
          <div class="summary-sub">${Object.entries(byMode).map(([m, v]) => `${MODES[m].label} ${fmtMin(v)}`).join('<br>') || '이동 없음'}
            ${lastArrive ? `<br>마지막 도착 ${lastArrive}` : ''}</div>
        </div>
        <div class="summary-card cost">
          <div class="summary-label">💴 이 날 예상 경비</div>
          <div class="summary-value">${yen(cost.total)}</div>
          <div class="summary-sub">≈ ${won(cost.total)}<br>식비 ${yen(cost.food)} · 교통 ${yen(cost.transport)} · 기타 ${yen(cost.other)}</div>
        </div>
        <div class="trip-total">
          <span>전체 여행 경비 <b>₩${krwFmt(tripKrw)}</b> <span class="krw">(일정 ${yen(tripYen)}${bookingKrw ? ` + 예약 ₩${krwFmt(bookingKrw)}` : ''})</span></span>
          <span>환율 ¥100 = ₩<input type="number" id="krw-rate" min="0" step="1" value="${Math.round((state.settings.krwPerJpy || 0) * 100)}" /></span>
        </div>
      </div>
      ${todaysBookings.length ? `<div class="day-bookings">${todaysBookings.map((b) => {
        const t = BOOKING_TYPES[b.type] || BOOKING_TYPES.etc;
        const isCheckout = b.type === 'hotel' && b.endDate === day.date && b.date !== day.date;
        return `<div class="day-booking" data-act="open-booking" data-id="${b.id}">
          <span class="when">${esc((isCheckout ? b.endTime : b.time) || '종일')}</span>
          <span>${t.emoji} <b>${esc(b.title)}</b>${isCheckout ? ' (체크아웃)' : ''}</span>
          ${b.files?.length ? `<span class="clip">📎 ${b.files.length}</span>` : ''}
        </div>`;
      }).join('')}</div>` : ''}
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
            <button class="icon" data-act="up" data-i="${i}" title="위로" ${i === 0 ? 'disabled' : ''}>${ic('chevron-up')}</button>
            <button class="icon" data-act="down" data-i="${i}" title="아래로" ${i === day.stops.length - 1 ? 'disabled' : ''}>${ic('chevron-down')}</button>
            <button class="icon" data-act="remove" data-i="${i}" title="일정에서 빼기">${ic('x')}</button>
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
              <button class="icon" data-act="recalc" data-i="${i}" title="자동 계산">${ic('refresh')}</button>
              ${next ? `<a href="${gmapsDirUrl(p, next, seg.mode)}" target="_blank" rel="noopener">구글맵 길찾기 ↗</a>` : ''}
            </div>
            <div class="seg-row" style="margin-top:4px">
              <input class="seg-note" data-field="note" data-i="${i}" value="${esc(seg.note || '')}" placeholder="메모 (예: 미도스지선 난바→우메다)" />
              <span class="seg-cost">교통비 ¥<input type="number" min="0" step="10" data-field="segcost" data-i="${i}" value="${seg.cost || ''}" placeholder="0" /></span>
            </div>
          </div>`;
      }
    });

    if (!day.stops.length) html += '<div class="empty"><div class="empty-emoji">🗓️</div>이 날의 일정이 비어 있어요<br><small>위에서 장소를 추가하거나, 지도의 장소 팝업에서 “+ 추가”를 눌러주세요</small></div>';
    $('#day-detail').innerHTML = html;
  }

  function renderAll() {
    // 입력 중인 칸이 있으면(친구의 실시간 수정 등) 입력이 끝난 뒤 다시 그림
    const active = document.activeElement;
    if (renderAll.deferIfTyping && active && active.closest('#panel') && /INPUT|TEXTAREA|SELECT/.test(active.tagName)) {
      renderAll.pending = true;
      return;
    }
    renderAll.pending = false;
    renderPlaces();
    renderPlan();
    renderBookings();
    renderTripBar();
    renderMap();
  }
  document.addEventListener('focusout', () => setTimeout(() => {
    if (renderAll.pending && !(document.activeElement && document.activeElement.closest('#panel input, #panel textarea, #panel select'))) {
      renderAll.deferIfTyping = false; renderAll(); renderAll.deferIfTyping = true;
    }
  }, 50));

  // ---------- 이벤트 ----------
  // 탭 전환
  document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => {
    ui.tab = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('#panel > .tab-body').forEach((el) => el.classList.toggle('hidden', el.id !== 'tab-' + ui.tab));
    panelEl.dataset.tab = ui.tab;
    if (ui.tab === 'talk') {
      if (isMobile()) setSheet('full');
      return;
    }
    renderAll();
    $('#tab-' + ui.tab).scrollTop = 0;
    if (isMobile() && panelEl.dataset.sheet === 'peek') setSheet('half');
    if (ui.tab === 'plan') fitToVisible();
  }));

  // 검색
  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(liveTimer);
    const q = $('#search-input').value.trim();
    if (q) searchPlaces(q);
    $('#search-input').blur();
  });
  // 입력하는 동안 자동완성 (링크·좌표는 제외)
  let liveTimer = null;
  $('#search-input').addEventListener('input', () => {
    clearTimeout(liveTimer);
    const q = $('#search-input').value.trim();
    if (!q) { $('#search-results').innerHTML = ''; searchSeq++; return; }
    if (q.length < 2 || /https?:|goo\.gl|\d+\.\d+\s*,/.test(q)) return;
    liveTimer = setTimeout(() => searchPlaces(q, { live: true }), 450);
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
      case 'ai-info':
        e.preventDefault(); e.stopPropagation(); map.closePopup();
        openAiInfo(el.dataset.id ? { id: el.dataset.id } : {
          name: el.dataset.name, nameKo: el.dataset.nameKo, address: el.dataset.address, lat: +el.dataset.lat, lng: +el.dataset.lng, cat: el.dataset.cat,
        });
        return;
      case 'ai-recommend':
        e.preventDefault(); e.stopPropagation(); map.closePopup();
        openRecommend({ lat: +el.dataset.lat, lng: +el.dataset.lng, name: el.dataset.name || '' });
        return;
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
      case 'open-booking': openBookingDialog(state.bookings.find((b) => b.id === el.dataset.id)); return;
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
    if (!e.target.closest('#btn-del-day')) return;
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
  $('#btn-more').addEventListener('click', (e) => { e.stopPropagation(); $('#more-menu').classList.toggle('hidden'); });

  // ---------- 앱으로 설치 (PWA) ----------
  let installPrompt = null;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });
  window.addEventListener('appinstalled', () => { installPrompt = null; toast('설치됐어요! 홈 화면의 "오사카 여행" 아이콘으로 열어보세요'); });
  if (isStandalone() || IS_APP) $('#btn-install').classList.add('hidden');
  $('#btn-install').addEventListener('click', async () => {
    $('#more-menu').classList.add('hidden');
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      return;
    }
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const steps = ios
      ? (/CriOS|FxiOS|EdgiOS|KAKAOTALK|NAVER|Instagram/.test(ua)
        ? `<p class="notice">아이폰은 <b>사파리</b>에서만 설치할 수 있어요. 이 주소를 사파리로 열어주세요.</p>` : '')
        + `<ol class="install-steps">
          <li>화면 아래(또는 위)의 <b>공유 버튼</b> <span class="kbd">⬆︎</span> 을 눌러요</li>
          <li>목록을 내려서 <b>홈 화면에 추가</b>를 눌러요</li>
          <li>오른쪽 위 <b>추가</b>를 누르면 끝!</li></ol>`
      : /KAKAOTALK|NAVER|Instagram|FBAN/.test(ua)
        ? `<p class="notice">앱 안의 브라우저에서는 설치가 안 돼요. 오른쪽 위 메뉴에서 <b>다른 브라우저로 열기</b>(크롬)를 눌러주세요.</p>`
        : `<ol class="install-steps">
          <li>크롬 오른쪽 위 <b>⋮ 메뉴</b>를 눌러요</li>
          <li><b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 눌러요</li>
          <li><b>설치</b>를 누르면 끝!</li></ol>
          <p class="hint">PC 크롬은 주소창 오른쪽의 설치 아이콘(모니터 모양)을 눌러도 돼요.</p>`;
    let d = $('#install-dialog');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'install-dialog'; document.body.appendChild(d);
      d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
    }
    d.innerHTML = `<div class="sheet">
      <div class="install-head"><img src="icons/icon-192.png" alt="" /><div><h2>앱으로 설치하기</h2>
      <p class="hint">홈 화면에 아이콘이 생기고, 주소창 없이 앱처럼 열려요</p></div></div>
      ${steps}
      <div class="dialog-actions"><span class="spacer"></span><button class="primary" data-close>알겠어요</button></div></div>`;
    d.showModal();
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('서비스 워커 등록 실패', e)));
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu-wrap')) $('#more-menu').classList.add('hidden'); });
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
      if (!confirm('현재 여행 데이터를 불러온 파일로 바꿀까요?')) return;
      state = normalizeState(data);
      ui.dayId = state.days[0].id;
      save(); renderAll(); fitToVisible();
      toast('불러오기 완료');
    } catch (err) {
      toast('올바른 백업 파일이 아니에요');
    } finally {
      e.target.value = '';
    }
  });

  // =====================================================================
  // 예약 · 티켓 보관함 (PDF·사진 첨부)
  // =====================================================================
  const BOOKING_TYPES = {
    flight:     { label: '항공권',      emoji: '✈️', color: '#3182f6', start: '출발', end: '도착' },
    hotel:      { label: '숙소',        emoji: '🏨', color: '#00a37a', start: '체크인', end: '체크아웃' },
    ticket:     { label: '티켓·입장권', emoji: '🎟️', color: '#8b5cf6', start: '이용일', end: null },
    restaurant: { label: '식당 예약',   emoji: '🍽️', color: '#ff5b4f', start: '예약일', end: null },
    transport:  { label: '교통·패스',   emoji: '🚄', color: '#f59e0b', start: '사용 시작', end: '사용 종료' },
    car:        { label: '렌터카',      emoji: '🚗', color: '#0ea5e9', start: '대여', end: '반납' },
    etc:        { label: '기타',        emoji: '📎', color: '#6b7280', start: '날짜', end: '종료' },
  };
  const MAX_FILE_MB = 50;
  const krwFmt = (n) => (Math.round((n || 0) / 100) * 100).toLocaleString('ko-KR');
  const newFileId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  }));
  const isImage = (f) => /^image\//.test(f.mime || '');
  const isPdf = (f) => f.mime === 'application/pdf' || /\.pdf$/i.test(f.name || '');
  const fmtSize = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(b / 1024))}KB`);

  function bookingsTotalKrw() {
    return state.bookings.reduce((a, b) => {
      const amt = +b.amount || 0;
      return a + (b.currency === 'JPY' ? amt * (state.settings.krwPerJpy || 0) : amt);
    }, 0);
  }

  function fmtDate(d) {
    if (!d) return '';
    const dt = new Date(d + 'T00:00:00');
    if (isNaN(dt)) return d;
    return `${dt.getMonth() + 1}월 ${dt.getDate()}일 (${'일월화수목금토'[dt.getDay()]})`;
  }

  // ---- 파일 URL (이 기기: IndexedDB / 클라우드: 서명된 임시 URL) ----
  const fileUrlCache = new Map();
  async function getFileUrl(f) {
    const hit = fileUrlCache.get(f.id);
    if (hit && hit.exp > Date.now()) return hit.url;
    let url;
    if (f.store === 'cloud') {
      if (sync.mode !== 'cloud') throw new Error('로그인해야 볼 수 있는 파일이에요');
      url = await Cloud.fileUrl(sync.tripId, f.id, f.name);
      fileUrlCache.set(f.id, { url, exp: Date.now() + 50 * 60 * 1000 });
    } else {
      const blob = await LocalFiles.get(f.id);
      if (!blob) throw new Error('이 기기에 파일이 없어요 (다른 기기에서 추가한 파일일 수 있어요)');
      url = URL.createObjectURL(blob);
      fileUrlCache.set(f.id, { url, exp: Infinity });
    }
    return url;
  }

  async function storeFile(file) {
    const id = newFileId();
    const meta = { id, name: file.name, mime: file.type || '', size: file.size, addedAt: Date.now() };
    if (sync.mode === 'cloud') {
      await Cloud.uploadFile(sync.tripId, id, file);
      meta.store = 'cloud';
    } else {
      await LocalFiles.put(id, file);
      meta.store = 'local';
    }
    return meta;
  }

  async function removeStoredFile(f) {
    try {
      if (f.store === 'cloud') { if (sync.mode === 'cloud') await Cloud.deleteFile(sync.tripId, f.id, f.name); }
      else await LocalFiles.remove(f.id);
    } catch (e) { console.warn('파일 삭제 실패', e); }
    fileUrlCache.delete(f.id);
  }

  function fileTileHtml(f, { removable = false, pending = false } = {}) {
    return `<div class="file-tile ${pending ? 'pending' : ''}" data-act="${pending ? '' : 'view-file'}" data-file="${esc(f.id)}" title="${esc(f.name)} · ${fmtSize(f.size || 0)}">
      ${isImage(f) ? `<img data-thumb="${esc(f.id)}" alt="" ${f._preview ? `src="${f._preview}"` : ''} />` : ''}
      <span class="ft-icon">${isPdf(f) ? '📄' : isImage(f) ? '🖼️' : '📎'}</span>
      <span class="ft-name">${esc(f.name)}</span>
      ${removable ? `<button type="button" class="ft-del" data-file-del="${esc(f.id)}" title="삭제">${ic('x')}</button>` : ''}
    </div>`;
  }

  // 화면에 그려진 사진 썸네일 채우기
  function loadThumbs(root) {
    root.querySelectorAll('img[data-thumb]:not([src])').forEach(async (img) => {
      const f = findFileMeta(img.dataset.thumb);
      if (!f) return;
      try { img.src = await getFileUrl(f); } catch { img.remove(); }
    });
  }

  function findFileMeta(id) {
    for (const b of state.bookings) {
      const f = (b.files || []).find((x) => x.id === id);
      if (f) return f;
    }
    return null;
  }

  function renderBookings() {
    const types = Object.keys(BOOKING_TYPES).filter((k) => state.bookings.some((b) => b.type === k));
    $('#booking-filter').innerHTML = state.bookings.length ? [['all', '전체']].concat(types.map((k) => [k, `${BOOKING_TYPES[k].emoji} ${BOOKING_TYPES[k].label}`]))
      .map(([k, l]) => `<button class="chip ${ui.bookingFilter === k ? 'active' : ''}" data-bfilter="${k}">${l}</button>`).join('') : '';

    const list = state.bookings.filter((b) => ui.bookingFilter === 'all' || b.type === ui.bookingFilter)
      .slice().sort((a, b) => `${a.date || '9999'}${a.time || ''}`.localeCompare(`${b.date || '9999'}${b.time || ''}`));
    if (!state.bookings.length) {
      $('#booking-list').innerHTML = `<div class="empty"><div class="empty-emoji">🎫</div>아직 저장된 예약이 없어요
        <small>비행기 표, 호텔 바우처, 유니버설 스튜디오 티켓 PDF나<br>캡처 사진을 예약 정보와 함께 보관하세요</small>
        <button class="primary" data-act="new-booking">＋ 첫 예약 추가하기</button></div>`;
      return;
    }
    const groups = new Map();
    list.forEach((b) => {
      const key = b.date || '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b);
    });
    $('#booking-list').innerHTML = [...groups.entries()].map(([date, items]) => `
      <div class="booking-group">
        <h4>${date ? fmtDate(date) : '날짜 미정'}</h4>
        ${items.map(bookingCardHtml).join('')}
      </div>`).join('');
    loadThumbs($('#booking-list'));
  }

  function bookingCardHtml(b) {
    const t = BOOKING_TYPES[b.type] || BOOKING_TYPES.etc;
    const place = b.placeId ? placeById(b.placeId) : null;
    const when = [
      b.date ? `${t.start} ${fmtDate(b.date)}${b.time ? ' ' + b.time : ''}` : (b.time || ''),
      (b.endDate || b.endTime) && t.end ? `${t.end} ${b.endDate && b.endDate !== b.date ? fmtDate(b.endDate) : ''}${b.endTime ? ' ' + b.endTime : ''}` : '',
    ].filter(Boolean).join(' → ');
    const amount = +b.amount ? (b.currency === 'JPY' ? yen(b.amount) : `₩${(+b.amount).toLocaleString('ko-KR')}`) : '';
    return `
      <div class="booking-card" data-act="open-booking" data-id="${b.id}">
        <div class="bc-top">
          <div class="bc-icon" style="background:${t.color}1a">${t.emoji}</div>
          <div class="bc-main">
            <div class="bc-type" style="color:${t.color}">${t.label}</div>
            <div class="bc-title">${esc(b.title)}</div>
            ${when ? `<div class="bc-when">${esc(when)}</div>` : ''}
            ${place ? `<div class="bc-when">📍 ${esc(place.name)}</div>` : ''}
          </div>
          ${amount ? `<div class="bc-amount">${amount}</div>` : ''}
        </div>
        <div class="bc-bottom">${b.confirmation ? `<div class="conf">예약번호 <code>${esc(b.confirmation)}</code>
            <button class="icon" data-act="copy" data-text="${esc(b.confirmation)}" title="복사">${ic('copy')}</button></div>` : ''}${b.memo ? `<div class="bc-memo">${esc(b.memo)}</div>` : ''}${b.files?.length ? `<div class="file-grid">${b.files.map((f) => fileTileHtml(f)).join('')}</div>` : ''}</div>
      </div>`;
  }

  // ---- 예약 편집 다이얼로그 ----
  const bdlg = $('#booking-dialog');
  const bform = $('#booking-form');
  const bdraft = { booking: null, type: 'flight', files: [], pending: [], removed: [] };

  function renderBookingTypePicker() {
    $('#booking-type').innerHTML = Object.entries(BOOKING_TYPES).map(([k, t]) =>
      `<button type="button" class="${bdraft.type === k ? 'active' : ''}" data-btype="${k}">${t.emoji} ${t.label}</button>`).join('');
    const t = BOOKING_TYPES[bdraft.type];
    $('#booking-date-label').textContent = `${t.start} 날짜`;
    $('#booking-end-label').textContent = `${t.end || '종료'} 날짜`;
    $('#booking-end-row').classList.toggle('hidden', !t.end);
    bform.title.placeholder = {
      flight: '예: 인천→간사이 KE723', hotel: '예: 호텔 그레이스리 난바', ticket: '예: 유니버설 스튜디오 재팬 1데이 + 익스프레스 4',
      restaurant: '예: 하리주 도톤보리 본점 19시 2명', transport: '예: 간사이 레일패스 2일권', car: '예: 토요타 렌터카 간사이공항점', etc: '예: 여행자 보험',
    }[bdraft.type];
  }

  function renderBookingFiles() {
    $('#booking-files').innerHTML = bdraft.files.map((f) => fileTileHtml(f, { removable: true }))
      .concat(bdraft.pending.map((f) => fileTileHtml(f.meta, { removable: true, pending: true }))).join('');
    loadThumbs($('#booking-files'));
  }

  function openBookingDialog(b, preset = {}) {
    bdraft.booking = b || null;
    bdraft.type = b ? b.type : (preset.type || 'flight');
    bdraft.files = b ? (b.files || []).slice() : [];
    bdraft.pending = [];
    bdraft.removed = [];
    $('#booking-dialog-title').textContent = b ? '예약 수정' : '예약 추가';
    bform.title.value = b?.title || '';
    bform.date.value = b?.date || preset.date || '';
    bform.time.value = b?.time || '';
    bform.endDate.value = b?.endDate || '';
    bform.endTime.value = b?.endTime || '';
    bform.confirmation.value = b?.confirmation || '';
    bform.amount.value = b?.amount || '';
    bform.currency.value = b?.currency || 'KRW';
    bform.memo.value = b?.memo || '';
    $('#booking-place').innerHTML = '<option value="">(없음)</option>' + state.places
      .map((p) => `<option value="${p.id}">${CATEGORIES[p.category]?.emoji || ''} ${esc(p.name)}</option>`).join('');
    bform.placeId.value = b?.placeId || '';
    $('#btn-booking-delete').classList.toggle('hidden', !b);
    $('#btn-booking-save').disabled = false;
    $('#btn-booking-save').textContent = '저장';
    renderBookingTypePicker();
    renderBookingFiles();
    bdlg.showModal();
  }

  $('#booking-type').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-btype]');
    if (!btn) return;
    bdraft.type = btn.dataset.btype;
    renderBookingTypePicker();
  });

  $('#booking-file-input').addEventListener('change', (e) => {
    for (const file of e.target.files) {
      if (file.size > MAX_FILE_MB * 1024 * 1024) { toast(`'${file.name}'은(는) ${MAX_FILE_MB}MB를 넘어요`); continue; }
      const meta = { id: 'pending-' + uid(), name: file.name, mime: file.type, size: file.size };
      if (/^image\//.test(file.type)) meta._preview = URL.createObjectURL(file);
      bdraft.pending.push({ file, meta });
    }
    e.target.value = '';
    renderBookingFiles();
  });

  $('#booking-files').addEventListener('click', (e) => {
    const del = e.target.closest('[data-file-del]');
    if (!del) return;
    e.preventDefault(); e.stopPropagation();
    const id = del.dataset.fileDel;
    const pi = bdraft.pending.findIndex((p) => p.meta.id === id);
    if (pi >= 0) bdraft.pending.splice(pi, 1);
    else {
      const fi = bdraft.files.findIndex((f) => f.id === id);
      if (fi >= 0) bdraft.removed.push(...bdraft.files.splice(fi, 1));
    }
    renderBookingFiles();
  }, true);

  bform.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = bform.title.value.trim();
    if (!title) return;
    const btn = $('#btn-booking-save');
    btn.disabled = true;
    try {
      const uploaded = [];
      for (let i = 0; i < bdraft.pending.length; i++) {
        btn.textContent = `업로드 중… (${i + 1}/${bdraft.pending.length})`;
        uploaded.push(await storeFile(bdraft.pending[i].file));
      }
      for (const f of bdraft.removed) await removeStoredFile(f);
      const data = {
        type: bdraft.type, title,
        date: bform.date.value, time: bform.time.value,
        endDate: BOOKING_TYPES[bdraft.type].end ? bform.endDate.value : '',
        endTime: BOOKING_TYPES[bdraft.type].end ? bform.endTime.value : '',
        confirmation: bform.confirmation.value.trim(),
        amount: Math.max(0, +bform.amount.value || 0), currency: bform.currency.value,
        placeId: bform.placeId.value || null,
        memo: bform.memo.value.trim(),
        files: bdraft.files.concat(uploaded),
        updatedAt: Date.now(),
      };
      if (bdraft.booking) {
        const target = state.bookings.find((b) => b.id === bdraft.booking.id);
        if (target) Object.assign(target, data); else state.bookings.push({ id: bdraft.booking.id, ...data });
      } else state.bookings.push({ id: uid(), createdAt: Date.now(), ...data });
      save();
      bdlg.close();
      renderAll();
      toast(uploaded.length ? `저장했어요 · 파일 ${uploaded.length}개 업로드` : '저장했어요');
    } catch (err) {
      console.error(err);
      toast(err.message || '저장에 실패했어요');
    } finally {
      btn.disabled = false;
      btn.textContent = '저장';
    }
  });

  $('#btn-booking-cancel').addEventListener('click', () => bdlg.close());
  $('#btn-booking-delete').addEventListener('click', async () => {
    const b = bdraft.booking;
    if (!b || !confirm(`'${b.title}' 예약을 삭제할까요?${b.files?.length ? `\n첨부 파일 ${b.files.length}개도 함께 삭제됩니다.` : ''}`)) return;
    for (const f of b.files || []) await removeStoredFile(f);
    state.bookings = state.bookings.filter((x) => x.id !== b.id);
    save();
    bdlg.close();
    renderAll();
  });
  $('#btn-add-booking').addEventListener('click', () => openBookingDialog(null, { type: ui.bookingFilter !== 'all' ? ui.bookingFilter : 'flight' }));

  // ---- 파일 보기 ----
  const vdlg = $('#viewer-dialog');
  // 휴대폰(특히 안드로이드)은 iframe 안에 PDF를 못 보여줘서 pdf.js로 직접 그림
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
  let pdfjsP = null;
  function loadPdfJs() {
    if (!pdfjsP) {
      pdfjsP = new Promise((resolve, reject) => {
        const sc = document.createElement('script');
        sc.src = PDFJS + 'pdf.min.js';
        sc.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; resolve(window.pdfjsLib); };
        sc.onerror = () => { pdfjsP = null; reject(new Error('PDF 보기 도구를 불러오지 못했어요')); };
        document.head.appendChild(sc);
      });
    }
    return pdfjsP;
  }
  async function renderPdf(url, box) {
    const lib = await loadPdfJs();
    const pdf = await lib.getDocument(url).promise;
    box.innerHTML = '<div class="pdf-pages"></div>';
    const wrap = box.firstChild;
    const width = Math.min(box.clientWidth || window.innerWidth, 1000) - 16;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (let i = 1; i <= Math.min(pdf.numPages, 30); i++) {
      if (!box.isConnected || box.firstChild !== wrap) return;
      const page = await pdf.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: (width / vp1.width) * dpr });
      const c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height; c.style.width = (vp.width / dpr) + 'px';
      wrap.appendChild(c);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    }
  }
  const usePdfJs = () => IS_APP || window.matchMedia('(pointer: coarse)').matches;

  async function openFileViewer(f) {
    $('#viewer-title').textContent = f.name;
    $('#viewer-content').innerHTML = '<span style="color:#fff">불러오는 중…</span>';
    vdlg.showModal();
    try {
      const url = await getFileUrl(f);
      $('#viewer-open').href = url;
      if (isPdf(f) && usePdfJs()) {
        $('#viewer-content').innerHTML = '<span style="color:#fff">PDF 여는 중…</span>';
        await renderPdf(url, $('#viewer-content'));
        return;
      }
      $('#viewer-content').innerHTML = isImage(f) ? `<img src="${url}" alt="${esc(f.name)}" />`
        : isPdf(f) ? `<iframe src="${url}" title="${esc(f.name)}"></iframe>`
          : `<a class="btn-link secondary" href="${url}" download="${esc(f.name)}">파일 내려받기</a>`;
    } catch (err) {
      $('#viewer-content').innerHTML = `<span style="color:#fff">${esc(err.message)}</span>`;
    }
  }
  $('#viewer-close').addEventListener('click', () => vdlg.close());
  vdlg.addEventListener('close', () => { $('#viewer-content').innerHTML = ''; });

  // 예약 탭의 클릭 (필터, 새 예약, 파일 보기, 복사)
  document.addEventListener('click', (e) => {
    const bf = e.target.closest('[data-bfilter]');
    if (bf) { ui.bookingFilter = bf.dataset.bfilter; renderBookings(); return; }
    if (e.target.closest('[data-file-del]')) return;
    const el = e.target.closest('[data-act="view-file"], [data-act="copy"], [data-act="new-booking"]');
    if (!el) return;
    e.stopPropagation();
    if (el.dataset.act === 'new-booking') { openBookingDialog(null); return; }
    if (el.dataset.act === 'copy') {
      navigator.clipboard?.writeText(el.dataset.text).then(() => toast('예약번호를 복사했어요'), () => toast(el.dataset.text));
      return;
    }
    const f = findFileMeta(el.dataset.file) || bdraft.files.find((x) => x.id === el.dataset.file);
    if (f) openFileViewer(f);
  }, true);

  // =====================================================================
  // 계정 · 친구
  // =====================================================================
  const adlg = $('#account-dialog');
  const avatarHtml = (p, cls = '') => `<span class="avatar ${cls}">${esc(((p && (p.display_name || p.username)) || '?').slice(0, 1).toUpperCase())}</span>`;
  let authTab = 'login';

  function renderAccountChip() {
    const chip = $('#btn-account');
    const p = Cloud.profile;
    if (Cloud.user && p) {
      chip.classList.add('logged-in');
      chip.innerHTML = `${avatarHtml(p)} ${esc(p.display_name || p.username)}`;
    } else {
      chip.classList.remove('logged-in');
      chip.textContent = '로그인';
    }
  }

  async function openAccountDialog() {
    adlg.showModal();
    await renderAccountDialog();
  }

  async function renderAccountDialog() {
    const body = $('#account-body');
    if (!Cloud.configured) {
      body.innerHTML = `
        <h2>로그인 · 친구와 공유</h2>
        <div class="notice">
          로그인과 친구 공유 기능을 쓰려면 사이트 관리자가 <b>Supabase</b>(무료)를 한 번 연결해야 해요.<br><br>
          1. supabase.com 에서 프로젝트 만들기<br>
          2. SQL Editor에서 <code>supabase/schema.sql</code> 실행<br>
          3. <code>js/config.js</code>에 Project URL과 anon key 입력<br><br>
          자세한 방법은 저장소의 README를 참고하세요. 그 전까지는 이 기기에만 저장돼요.
        </div>
        <div class="dialog-actions"><span class="spacer"></span><button class="secondary" data-close>닫기</button></div>`;
      return;
    }
    if (!Cloud.client) {
      body.innerHTML = '<h2>연결 중…</h2><p class="hint">잠시만 기다려주세요</p>';
      return;
    }
    if (!Cloud.user) {
      body.innerHTML = `
        <h2>${authTab === 'login' ? '로그인' : '회원가입'}</h2>
        <div class="auth-tabs">
          <button type="button" class="${authTab === 'login' ? 'active' : ''}" data-auth-tab="login">로그인</button>
          <button type="button" class="${authTab === 'signup' ? 'active' : ''}" data-auth-tab="signup">회원가입</button>
        </div>
        <form id="auth-form" class="sheet" style="padding:0;overflow:visible">
          <label>아이디 <input name="loginId" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" required placeholder="영문 소문자·숫자·_ 3~20자 (이름 아님)" /></label>
          ${authTab === 'signup' ? '<label>이름 (친구에게 보이는 이름) <input name="name" placeholder="예: 민준" /></label>' : ''}
          <p class="form-warn hidden" id="id-warn"></p>
          <label>비밀번호 <input name="pw" type="password" autocomplete="${authTab === 'login' ? 'current-password' : 'new-password'}" required minlength="6" placeholder="6자 이상" /></label>
          <p class="form-warn hidden" id="pw-warn">⚠️ 비밀번호에 한글이 들어가 있어요. 한/영 키를 확인하세요.</p>
          <p class="form-error" id="auth-error"></p>
          <div class="dialog-actions" style="position:static">
            <button type="button" class="secondary" data-close>닫기</button><span class="spacer"></span>
            <button type="submit" class="primary">${authTab === 'login' ? '로그인' : '가입하고 시작하기'}</button>
          </div>
        </form>
        ${authTab === 'signup' ? '<p class="hint">가입하면 친구에게 아이디를 알려주고 일정을 함께 편집할 수 있어요.</p>' : ''}`;
      body.querySelector('[name=loginId]').focus();
      return;
    }

    const p = Cloud.profile || { username: '?' };
    body.innerHTML = `
      <div class="profile-card">${avatarHtml(p, 'lg')}
        <div><div class="pc-name">${esc(p.display_name || p.username)}</div>
        <div class="pc-id">아이디 @${esc(p.username)} <button class="icon" data-act="copy" data-text="${esc(p.username)}" title="아이디 복사">${ic('copy')}</button></div></div>
        <span class="spacer"></span><button class="secondary small" id="btn-logout">로그아웃</button>
      </div>
      <h3>친구 추가</h3>
      <form class="inline-form" id="friend-form">
        <input name="fid" placeholder="친구 아이디 입력" autocomplete="off" />
        <button class="primary" type="submit">요청</button>
      </form>
      <div id="friend-lists"><p class="hint">불러오는 중…</p></div>
      <details class="pw-change">
        <summary>🔒 비밀번호 변경</summary>
        <form class="inline-form" id="pw-form">
          <input name="newpw" type="password" autocomplete="new-password" minlength="6" placeholder="새 비밀번호 (6자 이상)" />
          <button class="secondary" type="submit">변경</button>
        </form>
        <p class="form-warn hidden" id="newpw-warn">⚠️ 비밀번호에 한글이 들어가 있어요. 한/영 키를 확인하세요.</p>
      </details>
      <div class="dialog-actions"><span class="spacer"></span><button class="secondary" data-close>닫기</button></div>`;
    await renderFriendLists();
  }

  async function renderFriendLists() {
    const box = $('#friend-lists');
    if (!box) return;
    try {
      const fr = await Cloud.listFriends();
      const row = (u, actions) => `<li>${avatarHtml(u)}<span class="p-name">${esc(u.display_name || u.username)}<small>@${esc(u.username)}</small></span>${actions}</li>`;
      box.innerHTML = `
        ${fr.incoming.length ? `<h3>받은 친구 요청</h3><ul class="people">${fr.incoming.map((u) => row(u,
          `<button class="primary small" data-friend-accept="${u.id}">수락</button><button class="secondary small" data-friend-remove="${u.id}">거절</button>`)).join('')}</ul>` : ''}
        <h3>내 친구 ${fr.friends.length}명</h3>
        <ul class="people">${fr.friends.map((u) => row(u, `<button class="icon" data-friend-remove="${u.id}" title="친구 삭제">${ic('x')}</button>`)).join('')
          || '<li class="empty-row">아직 친구가 없어요. 친구 아이디로 요청을 보내보세요</li>'}</ul>
        ${fr.outgoing.length ? `<h3>보낸 요청</h3><ul class="people">${fr.outgoing.map((u) => row(u,
          `<span class="role-tag">대기 중</span><button class="icon" data-friend-remove="${u.id}" title="요청 취소">${ic('x')}</button>`)).join('')}</ul>` : ''}`;
    } catch (err) {
      box.innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
    }
  }

  $('#btn-account').addEventListener('click', openAccountDialog);

  $('#account-body').addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-close]')) { adlg.close(); return; }
    const tab = t.closest('[data-auth-tab]');
    if (tab) { authTab = tab.dataset.authTab; renderAccountDialog(); return; }
    if (t.closest('#btn-logout')) {
      if (sync.dirty) await cloudSave();
      await Cloud.signOut();
      adlg.close();
      leaveCloud();
      toast('로그아웃했어요');
      return;
    }
    const acc = t.closest('[data-friend-accept]');
    const rem = t.closest('[data-friend-remove]');
    try {
      if (acc) { await Cloud.acceptFriend(acc.dataset.friendAccept); toast('친구가 되었어요'); await renderFriendLists(); }
      if (rem) { await Cloud.removeFriend(rem.dataset.friendRemove); await renderFriendLists(); }
    } catch (err) { toast(err.message); }
  });

  // 아이디 칸에 이름(한글)을 넣거나, 비밀번호를 한글 입력 상태로 치는 실수 알려주기
  $('#account-body').addEventListener('input', (e) => {
    const t = e.target;
    if (t.name === 'loginId') {
      const w = $('#id-warn');
      const v = t.value;
      const msg = /[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(v) ? '⚠️ 아이디는 영문이에요. 이름(예: 민준)이 아니라 가입할 때 만든 아이디(예: minjun)를 넣어주세요.'
        : /[A-Z]/.test(v) ? 'ℹ️ 대문자는 자동으로 소문자로 바뀌어요.'
          : /[^a-z0-9_]/i.test(v) ? '⚠️ 아이디에는 영문·숫자·_만 쓸 수 있어요 (띄어쓰기 불가).' : '';
      w.textContent = msg;
      w.classList.toggle('hidden', !msg);
    }
    if (t.name === 'pw') $('#pw-warn').classList.toggle('hidden', !/[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(t.value));
    if (t.name === 'newpw') $('#newpw-warn').classList.toggle('hidden', !/[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(t.value));
  });

  $('#account-body').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const formId = f.getAttribute('id');
    if (formId === 'pw-form') {
      try {
        await Cloud.changePassword(f.newpw.value);
        f.newpw.value = '';
        toast('비밀번호를 바꿨어요. 다음 로그인부터 새 비밀번호를 쓰세요');
      } catch (err) { toast(err.message); }
      return;
    }
    if (formId === 'friend-form') {
      try {
        const r = await Cloud.requestFriend(f.fid.value);
        toast(r.accepted ? `${r.target.display_name || r.target.username}님과 친구가 되었어요` : `${r.target.display_name || r.target.username}님에게 친구 요청을 보냈어요`);
        f.fid.value = '';
        await renderFriendLists();
      } catch (err) { toast(err.message); }
      return;
    }
    if (formId === 'auth-form') {
      const err = $('#auth-error');
      const btn = f.querySelector('[type=submit]');
      err.textContent = '';
      btn.disabled = true;
      try {
        if (authTab === 'signup') await Cloud.signUp(f.loginId.value, f.pw.value, f.elements.name.value.trim());
        else await Cloud.signIn(f.loginId.value, f.pw.value);
        adlg.close();
        await enterCloud();
        toast(`${Cloud.profile?.display_name || Cloud.profile?.username || ''}님, 환영해요!`);
      } catch (ex) {
        err.textContent = ex.message;
      } finally {
        btn.disabled = false;
      }
    }
  });

  // =====================================================================
  // 여행(일정) 선택 · 공유 · 실시간 동기화
  // =====================================================================
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const localHasContent = () => {
    const l = loadLocalState();
    return l.places.length > 0 || l.bookings.length > 0 || l.days.some((d) => d.stops.length);
  };

  function setSyncStatus(s) {
    sync.status = s;
    const dot = $('.trip-bar .sync-dot');
    if (dot) {
      dot.className = `sync-dot ${s === 'saved' ? '' : s}`;
      dot.title = { saved: '저장됨', saving: '저장 중…', error: '저장 실패 · 다시 시도 중' }[s];
    }
  }

  function renderTripBar() {
    renderAccountChip();
    const bar = $('#trip-bar');
    if (sync.mode !== 'cloud') {
      bar.innerHTML = `<span class="sync-dot" title="이 기기에 저장됨"></span>
        <div class="local-note"><b>이 기기에만 저장 중</b><br>${Cloud.user ? '여행을 불러오는 중…' : '로그인하면 친구와 함께 편집할 수 있어요'}</div>`;
      return;
    }
    const others = sync.members.filter((m) => m.id !== Cloud.user?.id);
    bar.innerHTML = `<span class="sync-dot ${sync.status === 'saved' ? '' : sync.status}"></span>
      <select id="trip-select" title="여행 선택">
        ${sync.trips.map((t) => `<option value="${t.id}" ${t.id === sync.tripId ? 'selected' : ''}>${esc(t.title)}${t.role === 'owner' ? '' : ` · ${esc(t.owner?.display_name || t.owner?.username || '친구')}님의 여행`}</option>`).join('')}
        <option value="__new">＋ 새 여행 만들기</option>
        ${localHasContent() ? '<option value="__upload">📤 이 기기에 있던 일정 올리기</option>' : ''}
      </select>
      ${others.length ? `<span class="members-stack" data-act="open-share" title="함께 편집 중: ${esc(others.map((m) => m.display_name || m.username).join(', '))}">${others.slice(0, 3).map((m) => avatarHtml(m)).join('')}</span>` : ''}
      <button class="secondary small" data-act="open-share">${ic('users')}공유</button>`;
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act="open-account"], [data-act="open-share"]');
    if (!el) return;
    e.preventDefault();
    if (el.dataset.act === 'open-account') openAccountDialog();
    else openShareDialog();
  });

  $('#trip-bar').addEventListener('change', async (e) => {
    if (e.target.id !== 'trip-select') return;
    const v = e.target.value;
    if (v === '__new') {
      const title = prompt('새 여행 이름', '오사카 여행');
      if (!title) { renderTripBar(); return; }
      const trip = await Cloud.createTrip(title.trim(), defaultState());
      await refreshTrips();
      await openTrip(trip.id);
    } else if (v === '__upload') {
      const title = prompt('올릴 여행 이름', '오사카 여행 (이 기기)');
      if (!title) { renderTripBar(); return; }
      const id = await uploadLocalAsTrip(title.trim());
      await refreshTrips();
      await openTrip(id);
    } else await openTrip(v);
  });

  async function refreshTrips() { sync.trips = await Cloud.listTrips(); }

  // 친구가 나를 여행에 초대하면 목록에 나타나도록 주기적으로·창 포커스 때 새로고침
  async function pollTrips() {
    if (sync.mode !== 'cloud' || !Cloud.user || document.activeElement?.id === 'trip-select') return;
    try {
      const before = new Set(sync.trips.map((t) => t.id));
      await refreshTrips();
      const added = sync.trips.filter((t) => !before.has(t.id) && t.role !== 'owner');
      if (added.length) toast(`'${added[0].title}' 여행에 초대받았어요 · 위쪽 목록에서 선택하세요`);
      if (added.length || sync.trips.length !== before.size) renderTripBar();
      if (!sync.trips.some((t) => t.id === sync.tripId)) { toast('이 여행에서 나가게 되었어요'); await enterCloud(); }
    } catch (e) { console.warn(e); }
  }
  window.addEventListener('focus', pollTrips);
  setInterval(pollTrips, 30000);

  // 이 기기에 있던 일정을 계정의 새 여행으로 업로드 (첨부 파일 포함)
  async function uploadLocalAsTrip(title) {
    const data = loadLocalState();
    const trip = await Cloud.createTrip(title, data);
    let n = 0;
    for (const b of data.bookings) {
      for (const f of b.files || []) {
        if (f.store === 'cloud') continue;
        const blob = await LocalFiles.get(f.id);
        if (!blob) continue;
        const file = new File([blob], f.name, { type: f.mime || blob.type });
        await Cloud.uploadFile(trip.id, f.id, file);
        f.store = 'cloud';
        n++;
      }
    }
    if (n) await Cloud.saveTrip(trip.id, title, data, trip.version);
    toast(`이 기기의 일정을 '${title}'(으)로 올렸어요${n ? ` · 파일 ${n}개` : ''}`);
    return trip.id;
  }

  async function openTrip(id) {
    if (sync.dirty) await cloudSave();
    if (sync.unsubscribe) { sync.unsubscribe(); sync.unsubscribe = null; }
    const row = await Cloud.loadTrip(id);
    sync.mode = 'cloud';
    sync.tripId = row.id;
    sync.title = row.title;
    sync.ownerId = row.owner_id;
    sync.version = row.version;
    sync.dirty = false;
    state = normalizeState(row.data);
    sync.base = clone(state);
    sync.role = row.owner_id === Cloud.user.id ? 'owner' : 'editor';
    ui.dayId = state.days[0].id;
    fileUrlCache.clear();
    localStorage.setItem(`tripToOsaka.lastTrip.${Cloud.user.id}`, row.id);
    try { sync.members = await Cloud.listMembers(row.id); } catch { sync.members = []; }
    sync.unsubscribe = Cloud.subscribeTrip(row.id, onRemoteUpdate);
    setSyncStatus('saved');
    renderAll();
    fitToVisible();
    state.days.forEach(refreshDaySegments);
  }

  async function enterCloud() {
    try {
      await refreshTrips();
      let id = localStorage.getItem(`tripToOsaka.lastTrip.${Cloud.user.id}`);
      if (!sync.trips.some((t) => t.id === id)) id = sync.trips[0]?.id;
      if (!id) {
        // 첫 로그인: 이 기기에 있던 일정이 있으면 옮길지 물어봄
        if (localHasContent() && confirm('이 기기에 있던 장소·일정·예약을 내 계정으로 옮길까요?\n(옮기면 친구와 공유할 수 있어요)')) {
          id = await uploadLocalAsTrip('오사카 여행');
        } else {
          id = (await Cloud.createTrip('오사카 여행', defaultState())).id;
        }
        await refreshTrips();
      }
      await openTrip(id);
    } catch (err) {
      console.error(err);
      toast(err.message || '여행을 불러오지 못했어요');
    }
  }

  function leaveCloud() {
    if (sync.unsubscribe) { sync.unsubscribe(); sync.unsubscribe = null; }
    Object.assign(sync, { mode: 'local', tripId: null, title: '', version: 0, base: null, dirty: false, trips: [], members: [] });
    clearTimeout(sync.timer);
    state = loadLocalState();
    ui.dayId = state.days[0].id;
    fileUrlCache.clear();
    renderAll();
  }

  // ---- 저장 & 충돌 병합 ----
  // 같은 항목을 두 사람이 동시에 고친 경우에만 내 수정이 우선, 나머지는 서로의 수정을 모두 살림
  function mergeList(base = [], local = [], remote = []) {
    const B = new Map(base.map((x) => [x.id, JSON.stringify(x)]));
    const L = new Map(local.map((x) => [x.id, x]));
    const R = new Map(remote.map((x) => [x.id, x]));
    const ids = local.map((x) => x.id).concat(remote.map((x) => x.id).filter((id) => !L.has(id)));
    const out = [];
    for (const id of ids) {
      const b = B.get(id), l = L.get(id), r = R.get(id);
      const lChanged = l ? JSON.stringify(l) !== b : b !== undefined;
      const rChanged = r ? JSON.stringify(r) !== b : b !== undefined;
      if (l && r) out.push(lChanged ? l : r);
      else if (l) { if (b === undefined || lChanged) out.push(l); } // 상대가 지웠고 나는 안 고쳤으면 삭제
      else if (r) { if (b === undefined || rChanged) out.push(r); } // 내가 지웠고 상대가 안 고쳤으면 삭제
    }
    return out;
  }

  function mergeState(base, local, remote) {
    base = normalizeState(clone(base || defaultState()));
    const merged = {
      ...remote,
      places: mergeList(base.places, local.places, remote.places),
      days: mergeList(base.days, local.days, remote.days),
      bookings: mergeList(base.bookings, local.bookings, remote.bookings),
      settings: JSON.stringify(local.settings) !== JSON.stringify(base.settings) ? local.settings : remote.settings,
    };
    if (!merged.days.length) merged.days = defaultState().days;
    return merged;
  }

  function scheduleCloudSave() {
    sync.dirty = true;
    setSyncStatus('saving');
    clearTimeout(sync.timer);
    sync.timer = setTimeout(cloudSave, 700);
  }

  async function cloudSave() {
    clearTimeout(sync.timer);
    if (sync.mode !== 'cloud' || !sync.dirty) return;
    if (sync.saving) { sync.timer = setTimeout(cloudSave, 400); return; }
    sync.saving = true;
    sync.dirty = false;
    const tripId = sync.tripId;
    const snapshot = clone(state);
    try {
      let res = await Cloud.saveTrip(tripId, sync.title, snapshot, sync.version);
      let savedData = snapshot;
      for (let attempt = 0; res.conflict && attempt < 3; attempt++) {
        // 그 사이 친구가 저장함 → 최신 내용과 합쳐서 다시 저장
        const remote = await Cloud.loadTrip(tripId);
        savedData = mergeState(sync.base, snapshot, normalizeState(remote.data));
        sync.title = remote.title;
        res = await Cloud.saveTrip(tripId, remote.title, savedData, remote.version);
        if (!res.conflict) {
          // 저장하는 동안 내가 더 고친 내용도 살림
          state = normalizeState(mergeState(snapshot, state, savedData));
          if (!state.days.some((d) => d.id === ui.dayId)) ui.dayId = state.days[0].id;
          renderAll();
        }
      }
      if (res.conflict) throw new Error('동시 수정이 계속 겹쳐요');
      if (sync.tripId !== tripId) return;
      sync.version = res.version;
      sync.base = savedData;
      setSyncStatus(sync.dirty ? 'saving' : 'saved');
    } catch (err) {
      console.error(err);
      sync.dirty = true;
      setSyncStatus('error');
      sync.timer = setTimeout(cloudSave, 5000);
    } finally {
      sync.saving = false;
      if (sync.dirty && sync.status !== 'error') sync.timer = setTimeout(cloudSave, 300);
    }
  }

  function onRemoteUpdate(row) {
    if (sync.mode !== 'cloud' || row.id !== sync.tripId || row.version <= sync.version) return;
    const remote = normalizeState(row.data);
    state = (sync.dirty || sync.saving) ? normalizeState(mergeState(sync.base, state, remote)) : remote;
    sync.base = clone(remote);
    sync.version = row.version;
    sync.title = row.title;
    const t = sync.trips.find((x) => x.id === row.id);
    if (t) t.title = row.title;
    if (!state.days.some((d) => d.id === ui.dayId)) ui.dayId = state.days[0].id;
    renderAll();
    if (row.updated_by && row.updated_by !== Cloud.user?.id) {
      const who = sync.members.find((m) => m.id === row.updated_by);
      toast(`${who ? (who.display_name || who.username) : '친구'}님이 일정을 수정했어요`);
    }
  }

  // 창을 닫기 전에 저장 안 된 내용이 있으면 경고
  window.addEventListener('beforeunload', (e) => {
    if (sync.mode === 'cloud' && (sync.dirty || sync.saving)) { cloudSave(); e.preventDefault(); e.returnValue = ''; }
  });

  // ---- 공유 다이얼로그 ----
  const sdlg = $('#share-dialog');
  async function openShareDialog() {
    if (sync.mode !== 'cloud') { openAccountDialog(); return; }
    sdlg.showModal();
    $('#share-body').innerHTML = '<h2>여행 공유</h2><p class="hint">불러오는 중…</p>';
    await renderShareDialog();
  }

  async function renderShareDialog() {
    const isOwner = sync.role === 'owner';
    let friends = [];
    try {
      sync.members = await Cloud.listMembers(sync.tripId);
      if (isOwner) friends = (await Cloud.listFriends()).friends;
    } catch (err) { toast(err.message); }
    const memberIds = new Set(sync.members.map((m) => m.id));
    const candidates = friends.filter((f) => !memberIds.has(f.id));
    $('#share-body').innerHTML = `
      <h2>여행 공유</h2>
      ${isOwner ? `<label>여행 이름<div class="inline-form"><input id="trip-title" value="${esc(sync.title)}" /><button class="secondary" id="btn-rename">변경</button></div></label>`
        : `<p class="hint"><b>${esc(sync.title)}</b> · 친구가 만든 여행이에요. 함께 편집할 수 있어요.</p>`}
      <h3>함께하는 사람 ${sync.members.length}명</h3>
      <ul class="people">${sync.members.map((m) => `<li>${avatarHtml(m)}
        <span class="p-name">${esc(m.display_name || m.username)}<small>@${esc(m.username)}</small></span>
        <span class="role-tag">${m.role === 'owner' ? '만든 사람' : '편집 가능'}</span>
        ${isOwner && m.role !== 'owner' ? `<button class="icon" data-member-remove="${m.id}" title="내보내기">${ic('x')}</button>` : ''}</li>`).join('')}</ul>
      ${isOwner ? `<h3>친구 초대</h3>
        ${candidates.length ? `<div class="inline-form"><select id="invite-select">${candidates.map((f) => `<option value="${f.id}">${esc(f.display_name || f.username)} (@${esc(f.username)})</option>`).join('')}</select>
          <button class="primary" id="btn-invite">초대</button></div>
          <p class="hint">초대한 친구는 바로 이 여행을 보고 수정할 수 있어요.</p>`
          : `<p class="hint">초대할 친구가 없어요. 오른쪽 위 계정 메뉴에서 친구 아이디로 먼저 친구를 추가하세요.</p>`}` : ''}
      <div class="dialog-actions">
        ${isOwner ? '<button class="danger" id="btn-trip-delete">여행 삭제</button>' : '<button class="danger" id="btn-trip-leave">여행에서 나가기</button>'}
        <span class="spacer"></span><button class="secondary" data-close>닫기</button>
      </div>`;
  }

  $('#share-body').addEventListener('click', async (e) => {
    const t = e.target;
    try {
      if (t.closest('[data-close]')) { sdlg.close(); return; }
      if (t.closest('#btn-rename')) {
        const title = $('#trip-title').value.trim();
        if (!title) return;
        sync.title = title;
        const trip = sync.trips.find((x) => x.id === sync.tripId);
        if (trip) trip.title = title;
        sync.dirty = true;
        await cloudSave();
        renderTripBar();
        toast('여행 이름을 바꿨어요');
        return;
      }
      if (t.closest('#btn-invite')) {
        await Cloud.addMember(sync.tripId, $('#invite-select').value);
        toast('친구를 초대했어요');
        await renderShareDialog(); renderTripBar();
        return;
      }
      const rm = t.closest('[data-member-remove]');
      if (rm) {
        if (!confirm('이 친구를 여행에서 내보낼까요?')) return;
        await Cloud.removeMember(sync.tripId, rm.dataset.memberRemove);
        await renderShareDialog(); renderTripBar();
        return;
      }
      if (t.closest('#btn-trip-delete')) {
        if (!confirm(`'${sync.title}' 여행을 완전히 삭제할까요?\n함께하는 친구들도 더 이상 볼 수 없어요.`)) return;
        for (const b of state.bookings) for (const f of b.files || []) await removeStoredFile(f);
        await Cloud.deleteTrip(sync.tripId);
        sdlg.close();
        localStorage.removeItem(`tripToOsaka.lastTrip.${Cloud.user.id}`);
        sync.dirty = false;
        await enterCloud();
        return;
      }
      if (t.closest('#btn-trip-leave')) {
        if (!confirm(`'${sync.title}' 여행에서 나갈까요?`)) return;
        await Cloud.removeMember(sync.tripId, Cloud.user.id);
        sdlg.close();
        sync.dirty = false;
        await enterCloud();
      }
    } catch (err) { toast(err.message); }
  });

  async function startCloud() {
    renderTripBar();
    if (!Cloud.configured) return;
    try {
      await Cloud.init((user) => {
        window.dispatchEvent(new Event('ai-status'));
        if (user && sync.mode !== 'cloud') enterCloud();
        else if (!user && sync.mode === 'cloud') leaveCloud();
        renderTripBar();
      });
      renderTripBar();
      window.dispatchEvent(new Event('ai-status'));
      if (Cloud.user) await enterCloud();
    } catch (err) {
      console.error(err);
      toast('로그인 서버에 연결하지 못했어요 · 이 기기 모드로 계속해요');
    }
  }

  // ---------- 시작 ----------
  renderAll.deferIfTyping = true;
  if (window.Translate) Translate.TalkUI.init();
  renderAll();
  if (state.places.length) fitToVisible();
  state.days.forEach(refreshDaySegments);
  startCloud();
})();
