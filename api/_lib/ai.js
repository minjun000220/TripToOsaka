/* 서버 쪽 AI 공통 (Vercel 함수에서만 사용 — 키는 브라우저로 절대 보내지 않음)
 *
 * 환경 변수 (Vercel → Settings → Environment Variables)
 *   AI_PROXY_URL  아벤어학원 레벨테스트 사이트 주소 (예: https://xxx.vercel.app)
 *   AI_PROXY_KEY  그 사이트의 PARTNER_API_KEYS 에 등록한 이 사이트용 키
 *   (또는 OPENAI_API_KEY 로 OpenAI 직접 사용)
 *   SUPABASE_URL / SUPABASE_ANON_KEY  (선택) 없으면 js/config.js 와 같은 값을 씀
 */
'use strict';

const clean = (v) => String(v || '').trim().replace(/^['"]|['"]$/g, '').replace(/^Bearer\s+/i, '').trim();

function endpoint() {
  const proxy = clean(process.env.AI_PROXY_URL).replace(/\/+$/, '');
  const proxyKey = clean(process.env.AI_PROXY_KEY);
  if (proxy && proxyKey) return { base: /\/v1$/.test(proxy) ? proxy : `${proxy}/api/partner/v1`, key: proxyKey, proxy: true };
  const key = clean(process.env.OPENAI_API_KEY);
  if (key) return { base: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''), key, proxy: false };
  return null;
}
const aiConfigured = () => !!endpoint();

class AiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- 로그인 확인 (Supabase) ----------
// AI 는 비용이 드니까 로그인한 사람만 쓴다. 토큰 확인 결과는 5분 동안 기억.
const SUPABASE_URL = () => clean(process.env.SUPABASE_URL) || 'https://ekfevjwxoedwldqkumig.supabase.co';
const SUPABASE_KEY = () => clean(process.env.SUPABASE_ANON_KEY) || 'sb_publishable_Oaj2KKqGDz9s3mPwk0SPPg_FNHjbUfz';
const tokenCache = new Map();

async function requireUser(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!m) throw new AiError(401, '로그인하면 AI 기능을 쓸 수 있어요.');
  const token = m[1].trim();
  const hit = tokenCache.get(token);
  if (hit && hit.until > Date.now()) return hit.userId;
  let res;
  try {
    res = await fetch(`${SUPABASE_URL()}/auth/v1/user`, {
      headers: { apikey: SUPABASE_KEY(), Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new AiError(502, '로그인 정보를 확인하지 못했어요. 잠시 후 다시 해주세요.');
  }
  if (!res.ok) throw new AiError(401, '로그인이 만료됐어요. 다시 로그인해주세요.');
  const user = await res.json().catch(() => null);
  if (!user || !user.id) throw new AiError(401, '로그인이 만료됐어요. 다시 로그인해주세요.');
  if (tokenCache.size > 2000) tokenCache.clear();
  tokenCache.set(token, { userId: user.id, until: Date.now() + 5 * 60 * 1000 });
  return user.id;
}

// ---------- 사용 한도 (사람별, 서버 인스턴스별 대략) ----------
const usage = new Map();
const LIMITS = { translate: 400, photo: 60, places: 80, info: 60, recommend: 60, transcribe: 300 }; // 하루
function checkLimit(userId, kind) {
  const day = new Date().toISOString().slice(0, 10);
  const k = `${day}:${userId}:${kind}`;
  const n = (usage.get(k) || 0) + 1;
  usage.set(k, n);
  if (usage.size > 20000) usage.clear();
  if (n > (LIMITS[kind] || 100)) throw new AiError(429, '오늘 AI 사용 횟수를 다 썼어요. 내일 다시 이용해주세요.');
}

// ---------- OpenAI 호환 호출 ----------
async function call(path, init, timeoutMs = 60000) {
  const ep = endpoint();
  if (!ep) throw new AiError(503, '서버에 AI 설정이 없어요. (AI_PROXY_URL · AI_PROXY_KEY)');
  let res;
  try {
    res = await fetch(`${ep.base}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${ep.key}`, ...(init.headers || {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new AiError(502, e && e.name === 'TimeoutError' ? 'AI 응답이 너무 오래 걸려요. 다시 해주세요.' : 'AI 서버에 연결하지 못했어요.');
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || `HTTP ${res.status}`;
    console.error('[ai]', path, res.status, msg);
    if (res.status === 401) throw new AiError(502, ep.proxy ? 'AI_PROXY_KEY 가 레벨테스트 사이트에 등록된 키와 달라요.' : 'OpenAI 키가 올바르지 않아요.');
    if (res.status === 429) throw new AiError(429, 'AI 요청이 많아요. 잠시 후 다시 해주세요.');
    throw new AiError(502, 'AI 요청에 실패했어요. 잠시 후 다시 해주세요.');
  }
  return data ?? text;
}

function parseJson(content) {
  const s = String(content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(s); } catch { /* 아래에서 다시 */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { /* fallthrough */ } }
  throw new AiError(502, 'AI 응답을 읽지 못했어요. 다시 해주세요.');
}

/** JSON 으로 답을 받는 채팅. schema 가 있으면 structured output */
async function chatJson({ system, user, schema, name = 'result', maxTokens = 3000, temperature = 0.3, model = 'gpt-4.1-mini' }) {
  const data = await call('/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, temperature, max_tokens: maxTokens,
      response_format: schema ? { type: 'json_schema', json_schema: { name, strict: true, schema } } : { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
  const choice = data && data.choices && data.choices[0];
  if (!choice) throw new AiError(502, 'AI 응답이 비어 있어요.');
  if (choice.message && choice.message.refusal) throw new AiError(422, 'AI 가 이 요청에 답하지 않았어요.');
  return parseJson(choice.message && choice.message.content);
}

/** 웹 검색으로 최신 정보를 찾아 JSON 으로 답한다. 실패하면 검색 없이 다시 한다. */
async function searchJson({ system, user, maxTokens = 3000, location = true }) {
  try {
    const data = await call('/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-4o-mini-search-preview',
        max_tokens: maxTokens,
        web_search_options: {
          search_context_size: 'medium',
          ...(location ? { user_location: { type: 'approximate', approximate: { country: 'JP', city: 'Osaka', region: 'Osaka' } } } : {}),
        },
        messages: [{ role: 'system', content: `${system}\nReturn ONLY one JSON object, no markdown, no extra text.` }, { role: 'user', content: user }],
      }),
    }, 50000);
    const msg = data && data.choices && data.choices[0] && data.choices[0].message;
    const json = parseJson(msg && msg.content);
    const sources = ((msg && msg.annotations) || [])
      .filter((a) => a && a.type === 'url_citation' && a.url_citation && a.url_citation.url)
      .map((a) => ({ title: String(a.url_citation.title || '').slice(0, 120), url: a.url_citation.url }))
      .filter((s, i, arr) => arr.findIndex((x) => x.url === s.url) === i)
      .slice(0, 6);
    return { json, sources, web: true };
  } catch (e) {
    console.warn('[ai] 웹 검색 실패, 일반 모델로 다시', e && e.message);
    if (e instanceof AiError && e.status === 429 && /사용 횟수/.test(e.message)) throw e;
    const json = await chatJson({ system, user, maxTokens });
    return { json, sources: [], web: false };
  }
}

// ---------- 요청 본문 ----------
async function readRaw(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new AiError(413, '보낸 내용이 너무 커요.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function readJson(req, limit = 4_400_000) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const raw = await readRaw(req, limit);
  try { return JSON.parse(raw.toString('utf8') || '{}'); } catch { throw new AiError(400, '요청 형식이 올바르지 않아요.'); }
}

function sendError(res, e) {
  const status = e instanceof AiError ? e.status : 500;
  if (!(e instanceof AiError)) console.error(e);
  res.status(status).json({ error: e instanceof AiError ? e.message : 'AI 처리 중 오류가 났어요.', login: status === 401 });
}

module.exports = { AiError, aiConfigured, requireUser, checkLimit, call, chatJson, searchJson, readRaw, readJson, sendError, endpoint };
