/* POST /api/transcribe  (form-data: file, language, prompt) — 로그인한 사람만
 * 녹음한 말소리를 받아 적는다. 휴대폰·브라우저 음성 인식이 안 될 때 사용. → { text }
 */
'use strict';
const { AiError, aiConfigured, requireUser, checkLimit, call, readRaw, sendError } = require('./_lib/ai.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST 만 받아요' });
  try {
    if (!aiConfigured()) throw new AiError(503, '서버에 AI 설정이 없어요.');
    const userId = await requireUser(req);
    const type = String(req.headers['content-type'] || '');
    if (!/^multipart\/form-data/i.test(type)) throw new AiError(400, '녹음 파일이 없어요.');
    checkLimit(userId, 'transcribe');
    const raw = await readRaw(req, 4_400_000);
    if (raw.length < 1500) return res.status(200).json({ text: '' });
    const data = await call('/audio/transcriptions', { method: 'POST', headers: { 'Content-Type': type }, body: raw }, 55000);
    return res.status(200).json({ text: String((data && data.text) || '').trim() });
  } catch (e) {
    return sendError(res, e);
  }
};


