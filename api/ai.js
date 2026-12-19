/* POST /api/ai  { action, ... }  — 로그인한 사람만 (Authorization: Bearer <Supabase 토큰>)
 *   translate : { text, from, to }                 → { text }
 *   photo     : { image(base64 jpeg), lang }        → { kind, summary, items:[{ original, ko, price, note }] }
 *   places    : { query, near?:{lat,lng} }          → { results:[{ name, nameKo, address, cat, lat, lng, desc }], sources }
 *   info      : { name, address?, category?, lat?, lng? } → { summary, hours, menu:[...], tips:[...], ... , sources }
 *   recommend : { lat, lng, kind, place?, exclude? }  → { items:[...], sources }
 * GET /api/ai → { enabled }  (서버에 AI 설정이 있는지)
 */
'use strict';
const { AiError, aiConfigured, requireUser, checkLimit, chatJson, searchJson, readJson, sendError } = require('./_lib/ai.js');

const LANG = { ko: 'Korean', ja: 'Japanese', en: 'English' };
const CATS = ['food', 'cafe', 'shopping', 'sight', 'hotel', 'etc'];
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && v.trim() && isFinite(+v) ? +v : null));
const inKansai = (lat, lng) => lat != null && lng != null && lat > 33.4 && lat < 35.9 && lng > 134.0 && lng < 136.6;
const arr = (v, max = 20) => (Array.isArray(v) ? v.slice(0, max) : []);
const cat = (v) => (CATS.includes(v) ? v : 'etc');
const coords = (p) => {
  const lat = num(p && p.lat), lng = num(p && p.lng);
  return inKansai(lat, lng) ? { lat, lng } : null;
};

// ---------- 번역 ----------
async function translate(body) {
  const text = str(body.text, 2000);
  const from = LANG[body.from] ? body.from : 'ko';
  const to = LANG[body.to] ? body.to : 'ja';
  if (!text) throw new AiError(400, '번역할 내용이 없어요.');
  const r = await chatJson({
    name: 'translation',
    schema: { type: 'object', additionalProperties: false, required: ['translation'], properties: { translation: { type: 'string' } } },
    temperature: 0.2,
    maxTokens: 1500,
    system: `You are a professional interpreter helping a Korean tourist travelling in Osaka, Japan.
Translate the user's ${LANG[from]} text into natural, spoken ${LANG[to]} that a local would actually say.
${to === 'ja' ? '- Use polite です/ます style suitable for shop staff, restaurants, hotels, taxis and strangers.\n' : ''}${to === 'ko' ? '- Use natural Korean 해요체. Keep Japanese proper nouns (shop, station, dish names) in Korean pronunciation, adding the meaning in parentheses when helpful (e.g. 오코노미야키).\n' : ''}- The input may come from speech recognition: fix obvious recognition errors silently.
- Keep numbers, prices, times and names accurate. Do not add explanations.`,
    user: text,
  });
  return { text: str(r.translation, 4000) };
}

// ---------- 사진 번역 ----------
const PHOTO_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['kind', 'summary', 'items'],
  properties: {
    kind: { type: 'string', description: '사진 종류 (메뉴판, 안내문, 표지판, 상품 설명, 영수증 등) 한국어로 짧게' },
    summary: { type: 'string', description: '한국어 1~3문장 요약. 메뉴판이면 어떤 가게인지, 추천할 만한 것' },
    items: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['original', 'ko', 'price', 'note'],
        properties: {
          original: { type: 'string', description: '사진 속 원문 그대로' },
          ko: { type: 'string', description: '자연스러운 한국어 번역' },
          price: { type: 'string', description: '가격이 있으면 "¥980" 형식, 없으면 빈 문자열' },
          note: { type: 'string', description: '음식이면 어떤 요리인지 짧은 설명 (재료, 맛, 매운지 등), 아니면 필요한 경우만 짧은 설명. 없으면 빈 문자열' },
        },
      },
    },
  },
};
async function photo(body) {
  const image = str(body.image, 4_300_000).replace(/^data:image\/\w+;base64,/, '');
  if (image.length < 200) throw new AiError(400, '사진이 없어요.');
  const lang = body.lang === 'en' ? 'English' : 'Japanese';
  const r = await chatJson({
    name: 'photo_translation',
    schema: PHOTO_SCHEMA,
    temperature: 0.2,
    maxTokens: 6000,
    system: `You help a Korean tourist in Osaka read photos of menus, signs, notices, product labels and receipts.
Read ALL visible text in the photo (mainly ${lang}, but include any language other than Korean) in reading order and translate each line or menu item into natural Korean.
- For menus: one item per dish/drink, keep the price exactly as printed (convert to "¥1,200" style; include "세금 포함/별도" in the price string if printed), and explain unfamiliar dishes in "note" (ingredients, taste, spicy or not).
- Group tiny fragments into meaningful items. Skip decorative text that carries no meaning.
- If there is no readable text, return an empty items array and explain in summary.
All Korean must be natural. Do not invent text that is not in the photo.`,
    user: [
      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${image}`, detail: 'high' } },
      { type: 'text', text: '이 사진의 글자를 모두 읽고 한국어로 번역해 주세요.' },
    ],
  });
  return {
    kind: str(r.kind, 40),
    summary: str(r.summary, 600),
    items: arr(r.items, 80).map((i) => ({ original: str(i.original, 300), ko: str(i.ko, 300), price: str(i.price, 40), note: str(i.note, 300) }))
      .filter((i) => i.original || i.ko),
  };
}

// ---------- 장소 검색 ----------
async function places(body) {
  const query = str(body.query, 200);
  if (!query) throw new AiError(400, '검색어가 없어요.');
  const near = coords(body.near);
  const { json, sources, web } = await searchJson({
    maxTokens: 2500,
    system: `You are a local guide for Osaka and the Kansai area of Japan helping a Korean tourist find a place on a map.
The user typed a search (often Korean, possibly a Korean nickname or misspelling of a Japanese shop, restaurant, cafe, sight, station or hotel).
Find the real place(s) they most likely mean, searching the web. Prefer places in Osaka${near ? ` near latitude ${near.lat}, longitude ${near.lng}` : ''}; for chains list the most relevant branches (max 5).
JSON format:
{"results":[{"name_ja":"official Japanese name as written on Google Maps/Tabelog","name_ko":"Korean name","address_ja":"full Japanese address with 丁目-番-号, e.g. 大阪府大阪市中央区道頓堀1-7-26","category":"food|cafe|shopping|sight|hotel|etc","lat":34.6687,"lng":135.5013,"description_ko":"one short Korean sentence: what it is, famous for what"}]}
Rules: only real, currently operating places; address must be the real address; lat/lng as precise as you know (null if unsure); max 5 results, best match first; empty array if nothing matches.`,
    user: `검색어: ${query}`,
  });
  const results = arr(json.results, 6).map((r) => {
    const c = coords(r);
    return {
      name: str(r.name_ja, 120) || str(r.name_ko, 120),
      nameKo: str(r.name_ko, 120),
      address: str(r.address_ja, 200),
      cat: cat(r.category),
      lat: c ? c.lat : null, lng: c ? c.lng : null,
      desc: str(r.description_ko, 200),
    };
  }).filter((r) => r.name);
  return { results, sources, web };
}

// ---------- 가게 정보 (대표 메뉴·가격) ----------
async function info(body) {
  const name = str(body.name, 120);
  if (!name) throw new AiError(400, '장소 이름이 없어요.');
  const address = str(body.address, 200);
  const c = coords(body);
  const { json, sources, web } = await searchJson({
    maxTokens: 3500,
    system: `You are a meticulous local guide for Osaka helping a Korean tourist. Search the web (Google Maps, Tabelog, official sites, recent blogs) for up-to-date facts about ONE specific place and answer in Korean.
JSON format:
{"name_ko":"","name_ja":"","category":"food|cafe|shopping|sight|hotel|etc","summary":"2-3 Korean sentences: what it is and why people go",
"hours":"영업시간 (요일별 차이 포함, 모르면 빈 문자열)","closed":"정기휴일 (모르면 빈 문자열)","price_range":"1인 예산 예: ¥1,000~2,000",
"menu":[{"name_ko":"","name_ja":"","price_yen":1200,"description":"한국어 짧은 설명 (어떤 음식인지, 인기 여부)"}],
"tips":["한국어 팁: 웨이팅, 주문 방법(식권 자판기 등), 결제 수단, 추천 시간대, 예약 필요 여부"],
"reservation":"예약 필요/가능 여부 한 줄","nearest_station":"가까운 역과 도보 시간","address_ja":"","rating":"구글/타베로그 평점이 있으면 예: 구글 4.3 · 타베로그 3.5"}
Rules: for restaurants/cafes list the signature and popular items first (up to 12) with real prices in yen (number, null if unknown). For sights include admission fees as menu items (e.g. 성인 입장료). For shops list representative products if useful, otherwise empty menu.
Never invent facts: leave fields empty or null when unknown. Prices change, so prefer the most recent source.`,
    user: `장소: ${name}${address ? `\n주소: ${address}` : ''}${c ? `\n좌표: ${c.lat}, ${c.lng}` : ''}${body.category ? `\n종류: ${str(body.category, 20)}` : ''}`,
  });
  return {
    nameKo: str(json.name_ko, 120), nameJa: str(json.name_ja, 120), cat: cat(json.category),
    summary: str(json.summary, 800), hours: str(json.hours, 300), closed: str(json.closed, 120),
    priceRange: str(json.price_range, 120), reservation: str(json.reservation, 200),
    station: str(json.nearest_station, 120), address: str(json.address_ja, 200), rating: str(json.rating, 120),
    menu: arr(json.menu, 20).map((m) => ({
      name: str(m.name_ko, 100) || str(m.name_ja, 100), nameJa: str(m.name_ja, 100),
      price: (() => { const p = num(m.price_yen); return p != null && p >= 0 && p < 1e6 ? Math.round(p) : null; })(),
      desc: str(m.description, 200),
    })).filter((m) => m.name),
    tips: arr(json.tips, 8).map((t) => str(t, 300)).filter(Boolean),
    sources, web,
  };
}

// ---------- 주변 추천 ----------
const KIND = { food: '맛집 (현지인·관광객에게 유명한 식당)', cafe: '카페·디저트', sight: '관광지·볼거리', shopping: '쇼핑', any: '맛집·카페·볼거리 골고루' };
async function recommend(body) {
  const c = coords(body);
  if (!c) throw new AiError(400, '위치가 없어요. 오사카 주변 지도를 보고 있는지 확인해주세요.');
  const kind = KIND[body.kind] ? body.kind : 'any';
  const placeName = str(body.place, 120);
  const exclude = arr(body.exclude, 40).map((x) => str(x, 80)).filter(Boolean);
  const { json, sources, web } = await searchJson({
    maxTokens: 3500,
    system: `You are a local food & travel guide in Osaka recommending places to a Korean tourist. Search the web for well-reviewed, currently operating places.
JSON format:
{"area":"동네 이름 (한국어)","items":[{"name_ko":"","name_ja":"official Japanese name","category":"food|cafe|shopping|sight|hotel|etc","address_ja":"full Japanese address","lat":34.0,"lng":135.0,"walk_minutes":5,
"reason":"한국어 1~2문장: 왜 유명한지, 어떤 사람에게 좋은지","signature":"대표 메뉴/볼거리 (가격 포함, 예: 특제 라멘 ¥1,100)","price_range":"1인 예산 예: ¥1,000~1,500","hours":"영업시간 짧게"}]}
Rules: 6-8 places within about 1 km (walking distance) of the given point, closest and most famous first; real addresses; lat/lng as precise as you know (null if unsure); mix famous spots with local favourites; no permanently closed places.`,
    user: `위치: 위도 ${c.lat}, 경도 ${c.lng}${placeName ? ` (${placeName} 근처)` : ''}\n찾는 것: ${KIND[kind]}${exclude.length ? `\n이미 저장한 곳(빼 주세요): ${exclude.join(', ')}` : ''}`,
  });
  const items = arr(json.items, 10).map((r) => {
    const cc = coords(r);
    return {
      name: str(r.name_ja, 120) || str(r.name_ko, 120), nameKo: str(r.name_ko, 120), cat: cat(r.category),
      address: str(r.address_ja, 200), lat: cc ? cc.lat : null, lng: cc ? cc.lng : null,
      walk: num(r.walk_minutes), reason: str(r.reason, 400), signature: str(r.signature, 200),
      priceRange: str(r.price_range, 80), hours: str(r.hours, 120),
    };
  }).filter((r) => r.name);
  return { area: str(json.area, 60), items, sources, web };
}

const ACTIONS = { translate, photo, places, info, recommend };

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return res.status(200).json({ enabled: aiConfigured() });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST 만 받아요' });
  try {
    if (!aiConfigured()) throw new AiError(503, '서버에 AI 설정이 없어요.');
    const userId = await requireUser(req);
    const body = await readJson(req);
    const fn = ACTIONS[body && body.action];
    if (!fn) throw new AiError(400, '알 수 없는 요청이에요.');
    checkLimit(userId, body.action);
    return res.status(200).json(await fn(body));
  } catch (e) {
    return sendError(res, e);
  }
};


