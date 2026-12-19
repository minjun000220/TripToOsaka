/* AI 기능 (GPT) — 서버의 /api/ai, /api/transcribe 를 부른다. 로그인한 사람만 사용.
 *  AI.ready()            : 지금 AI 를 쓸 수 있는지 (서버 설정 + 로그인)
 *  AI.call(action, data) : 서버 AI 호출 → JSON (실패하면 Error, 로그인이 필요하면 err.login = true)
 *  AI.transcribe(blob, lang)
 *  AI.Recorder           : 말소리 녹음 (말을 멈추면 자동으로 끝남)
 */
(function (global) {
  'use strict';

  let enabled = null; // 서버에 AI 설정이 있는지 (처음 한 번 확인)
  let checking = null;
  function checkServer() {
    if (enabled !== null) return Promise.resolve(enabled);
    if (!checking) {
      checking = fetch('/api/ai', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : { enabled: false }))
        .then((j) => { enabled = !!j.enabled; return enabled; })
        .catch(() => { enabled = false; return false; })
        .finally(() => { checking = null; global.dispatchEvent(new Event('ai-status')); });
    }
    return checking;
  }

  const loggedIn = () => !!(global.Cloud && global.Cloud.user);
  /** 'ready' | 'login'(로그인하면 쓸 수 있음) | 'off'(서버에 설정 없음) | 'checking' */
  function status() {
    if (enabled === null) return 'checking';
    if (!enabled) return 'off';
    return loggedIn() ? 'ready' : 'login';
  }
  const ready = () => status() === 'ready';

  async function token() {
    const c = global.Cloud && global.Cloud.client;
    if (!c) return null;
    const { data } = await c.auth.getSession();
    return data && data.session ? data.session.access_token : null;
  }

  function loginError(msg) {
    return Object.assign(new Error(msg || '로그인하면 AI 기능을 쓸 수 있어요.'), { login: true });
  }

  async function call(action, data = {}, { timeout = 65000 } = {}) {
    await checkServer();
    if (!enabled) throw new Error('AI 기능이 아직 설정되지 않았어요.');
    const t = await token();
    if (!t) throw loginError();
    let res;
    try {
      res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ action, ...data }),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (e) {
      throw new Error(e && e.name === 'TimeoutError' ? 'AI 응답이 너무 오래 걸려요. 다시 해주세요.' : '인터넷 연결을 확인해주세요.');
    }
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) {
      if (res.status === 401) throw loginError(body && body.error);
      throw new Error((body && body.error) || `AI 오류 (${res.status})`);
    }
    return body;
  }

  async function transcribe(blob, lang = 'ko') {
    await checkServer();
    const t = await token();
    if (!enabled || !t) throw loginError();
    const type = blob.type || 'audio/webm';
    const ext = /mp4|m4a|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : 'webm';
    const form = new FormData();
    form.append('file', blob, `speech.${ext}`);
    form.append('language', lang);
    form.append('prompt', {
      ko: '한국인 여행자가 일본 오사카에서 가게 직원이나 사람들에게 하는 말입니다.',
      ja: '大阪の店員や地元の人が旅行者に話しています。',
      en: 'A person in Osaka is talking to a Korean tourist.',
    }[lang] || '');
    const res = await fetch('/api/transcribe', { method: 'POST', headers: { Authorization: `Bearer ${t}` }, body: form, signal: AbortSignal.timeout(60000) })
      .catch(() => { throw new Error('인터넷 연결을 확인해주세요.'); });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) {
      if (res.status === 401) throw loginError(body && body.error);
      throw new Error((body && body.error) || '받아 적기에 실패했어요.');
    }
    return body.text || '';
  }

  /* ---------- 녹음 (휴대폰·브라우저 음성 인식이 안 될 때) ----------
   * start() → 말을 하고 1.6초 조용하면 자동으로 끝남 (최대 30초). stop() 으로 바로 끝낼 수도 있음. */
  const recordSupported = () => !!(global.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  function pickType() {
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    return types.find((t) => global.MediaRecorder.isTypeSupported && global.MediaRecorder.isTypeSupported(t)) || '';
  }
  class Recorder {
    constructor({ onLevel } = {}) { this.onLevel = onLevel; this.active = false; }
    async start() {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const type = pickType();
      this.rec = new MediaRecorder(this.stream, type ? { mimeType: type } : undefined);
      this.chunks = [];
      this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
      this.done = new Promise((resolve) => { this.rec.onstop = () => resolve(new Blob(this.chunks, { type: this.rec.mimeType || type || 'audio/webm' })); });
      this.rec.start(250);
      this.active = true;
      this.spoke = false;
      // 말소리 감지: 말을 시작한 뒤 1.6초 조용하면 끝
      try {
        const AC = global.AudioContext || global.webkitAudioContext;
        this.ctx = new AC();
        const src = this.ctx.createMediaStreamSource(this.stream);
        const an = this.ctx.createAnalyser(); an.fftSize = 1024; src.connect(an);
        const buf = new Uint8Array(an.fftSize);
        let quietSince = performance.now();
        const started = performance.now();
        const tick = () => {
          if (!this.active) return;
          an.getByteTimeDomainData(buf);
          let sum = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
          const level = Math.sqrt(sum / buf.length);
          if (this.onLevel) this.onLevel(level);
          const now = performance.now();
          if (level > 0.035) { this.spoke = true; quietSince = now; }
          if ((this.spoke && now - quietSince > 1600) || now - started > 30000 || (!this.spoke && now - started > 8000)) { this.stop(); return; }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      } catch { setTimeout(() => this.stop(), 15000); }
      return this.done;
    }
    stop() {
      if (!this.active) return;
      this.active = false;
      try { this.rec.stop(); } catch { /* ignore */ }
      this.stream.getTracks().forEach((t) => t.stop());
      if (this.ctx) this.ctx.close().catch(() => {});
    }
  }

  global.AI = { checkServer, status, ready, call, transcribe, Recorder, recordSupported };
  checkServer();
})(window);
