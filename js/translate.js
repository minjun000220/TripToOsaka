/* 번역 · 통역
 *  - 대화 통역: 내가 한국어로 말하면 상대 언어(일본어·영어)로 번역해 읽어주고, 상대가 말하면 한국어로 보여주고 읽어줌
 *    (음성 인식 · 음성 합성은 브라우저 내장 Web Speech API)
 *  - 사진 번역: 사진 속 일본어·영어를 글자 인식(Tesseract.js, 브라우저에서 처리)한 뒤 한국어로 번역
 *  - 번역 엔진: 로그인했으면 GPT(서버 /api/ai, js/ai.js), 아니면 브라우저 내장 번역기(Chrome Translator API), 그것도 없으면 MyMemory 무료 번역 API
 *  - 사진 번역도 로그인했으면 GPT 가 사진을 직접 읽고 번역 (메뉴 설명·가격 포함), 아니면 기기 안 글자 인식
 *  - 음성 인식이 안 되는 기기(브라우저)에서는 녹음해서 GPT 로 받아 적기
 */
(function (global) {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (n) => (global.ic ? global.ic(n) : '');
  const LANG = {
    ko: { code: 'ko-KR', name: '한국어', label: '한국어', flag: '🇰🇷', type: '한국어로 입력해도 돼요' },
    ja: { code: 'ja-JP', name: '日本語', label: '일본어', flag: '🇯🇵', speaks: '相手が話す', listening: '聞いています… どうぞ話してください',
      type: '日本語で入力', replay: 'もう一度 再生', ocr: 'jpn', rate: 0.92 },
    en: { code: 'en-US', name: 'English', label: '영어', flag: '🇺🇸', speaks: 'They speak', listening: 'Listening… go ahead and speak',
      type: 'Type in English', replay: 'Play again', ocr: 'eng', rate: 0.95 },
  };
  const PARTNERS = ['ja', 'en'];

  // ============ 번역 엔진 ============
  // 이미 기기에 받아져 있는 경우에만 사용 (받는 중이면 그동안은 온라인 번역)
  const translators = new Map();
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  async function builtinTranslate(text, from, to) {
    if (!('Translator' in global)) return null;
    const key = from + '>' + to;
    try {
      if (!translators.has(key)) {
        translators.set(key, null);
        const avail = await withTimeout(global.Translator.availability({ sourceLanguage: from, targetLanguage: to }), 2000);
        if (avail !== 'available') return null;
        translators.set(key, await withTimeout(global.Translator.create({ sourceLanguage: from, targetLanguage: to }), 4000));
      }
      const t = translators.get(key);
      return t ? await withTimeout(t.translate(text), 6000) : null;
    } catch (e) {
      console.warn('내장 번역기 사용 불가', e);
      translators.set(key, null);
      return null;
    }
  }

  // MyMemory는 한 번에 500자까지라 줄 단위로 나눠 보냄
  function chunks(text, max = 450) {
    const out = []; let cur = '';
    text.split('\n').forEach((line) => {
      while (line.length > max) { if (cur) { out.push(cur); cur = ''; } out.push(line.slice(0, max)); line = line.slice(max); }
      if ((cur + '\n' + line).length > max && cur) { out.push(cur); cur = line; } else cur = cur ? cur + '\n' + line : line;
    });
    if (cur) out.push(cur);
    return out;
  }
  async function myMemory(text, from, to) {
    const parts = await Promise.all(chunks(text).map(async (q) => {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${from}|${to}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('번역 서버에 연결하지 못했어요');
      const j = await res.json();
      if (+j.responseStatus !== 200) throw new Error(/LIMIT|QUOTA/i.test(j.responseDetails || '') ? '오늘 무료 번역 사용량을 다 썼어요' : '번역에 실패했어요');
      return String(j.responseData.translatedText || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    }));
    return parts.join('\n');
  }
  const aiReady = () => !!(global.AI && global.AI.ready());
  /** 번역 → { text, engine: 'ai' | 'builtin' | 'mymemory' } */
  async function translateEx(text, from, to, { ai = true } = {}) {
    text = (text || '').trim();
    if (!text) return { text: '', engine: '' };
    if (ai && aiReady()) {
      try {
        const r = await global.AI.call('translate', { text, from, to }, { timeout: 25000 });
        if (r && r.text) return { text: r.text, engine: 'ai' };
      } catch (e) { console.warn('AI 번역 실패, 기본 번역 사용', e); }
    }
    const b = await builtinTranslate(text, from, to);
    if (b != null) return { text: b, engine: 'builtin' };
    return { text: await myMemory(text, from, to), engine: 'mymemory' };
  }
  async function translate(text, from, to, opts) {
    return (await translateEx(text, from, to, opts)).text;
  }

  // ============ 음성 ============
  // 안드로이드 앱(Capacitor)에서는 휴대폰 자체 음성 인식·읽기 기능을 사용
  // 앱은 배포된 사이트를 불러오기 때문에 @capacitor/core 의 registerPlugin 이 없다.
  // 그래서 앱이 넣어 주는 Capacitor.nativePromise 로 휴대폰 기능을 직접 부른다.
  const Native = (() => {
    const C = global.Capacitor;
    if (!C || !C.isNativePlatform || !C.isNativePlatform()) return null;
    const plugin = (name, methods) => {
      if (C.registerPlugin) return C.registerPlugin(name);
      if (!C.nativePromise) return null;
      const o = {};
      methods.forEach((m) => { o[m] = (opts) => C.nativePromise(name, m, opts || {}); });
      return o;
    };
    const SR = plugin('SpeechRecognition', ['available', 'start', 'stop', 'checkPermissions', 'requestPermissions']);
    const TTS = plugin('TextToSpeech', ['speak', 'stop']);
    return SR && TTS ? { SR, TTS } : null;
  })();
  const SR = Native ? true : (global.SpeechRecognition || global.webkitSpeechRecognition);
  const canRecord = () => !!(global.AI && global.AI.recordSupported());
  const synth = Native ? null : global.speechSynthesis;
  function voiceFor(lang) {
    const vs = synth ? synth.getVoices() : [];
    return vs.find((v) => v.lang === LANG[lang].code && /Google|Kyoko|Yuna|Samantha|Siri|Natural/i.test(v.name))
      || vs.find((v) => v.lang.replace('_', '-').startsWith(lang));
  }
  function speak(text, lang) {
    if (Native) {
      if (!text) return;
      Native.TTS.stop().catch(() => {}).then(() => Native.TTS.speak({ text, lang: LANG[lang].code, rate: LANG[lang].rate ? LANG[lang].rate + 0.03 : 1.0 }))
        .catch((e) => console.warn('읽기 실패', e));
      return;
    }
    if (!synth || !text) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LANG[lang].code;
    const v = voiceFor(lang); if (v) u.voice = v;
    u.rate = LANG[lang].rate || 1;
    synth.speak(u);
  }
  // iOS는 사용자 동작 안에서 한 번 말해야 이후 자동 읽기가 됨
  let unlocked = false;
  function unlockSpeech() {
    if (unlocked || !synth) return;
    unlocked = true;
    const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u);
  }

  // ============ 글자 인식 (OCR) ============
  const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  const workers = new Map(); // 언어별 글자 인식기
  let onOcrProgress = null;
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('글자 인식 도구를 불러오지 못했어요'));
      document.head.appendChild(s);
    });
  }
  function getWorker(lang) {
    const code = LANG[lang].ocr;
    if (!workers.has(code)) {
      workers.set(code, (async () => {
        if (!global.Tesseract) await loadScript(TESS_URL);
        return global.Tesseract.createWorker(code, 1, {
          logger: (m) => onOcrProgress && onOcrProgress(m),
        });
      })().catch((e) => { workers.delete(code); throw e; }));
    }
    return workers.get(code);
  }
  // 큰 사진은 줄여서 처리 (속도)
  function loadImage(file, maxEdge = 1800) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxEdge / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('사진을 열 수 없어요')); };
      img.src = url;
    });
  }
  const CJK = '[\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef]';
  const tidy = (t) => t.replace(new RegExp(`(?<=${CJK})\\s+(?=${CJK})`, 'g'), '').replace(/\s+/g, ' ').trim();
  async function recognize(canvas, lang = 'ja') {
    const worker = await getWorker(lang);
    const { data } = await worker.recognize(canvas);
    const lines = (data.lines || []).map((l) => ({ text: tidy(l.text), conf: l.confidence, bbox: l.bbox }))
      .filter((l) => l.text && l.conf > (lang === 'en' ? 50 : 35) && (lang === 'en' ? /[A-Za-z]{2,}/ : /[぀-ヿ㐀-鿿A-Za-z0-9]/).test(l.text));
    return lines;
  }

  // ============ 화면 ============
  const TalkUI = {
    log: [],
    init() {
      const root = $('#tab-talk');
      if (!root) return;
      root.innerHTML = `
        <div class="talk-switch" role="tablist">
          <button class="active" data-mode="talk">${icon('mic')}대화 통역</button>
          <button data-mode="photo">${icon('camera')}사진 번역</button>
        </div>
        <div class="partner-row">
          <span>상대 언어</span>
          <div class="partner-pick" role="radiogroup">
            ${PARTNERS.map((l) => `<button data-partner="${l}" role="radio">${LANG[l].flag} ${LANG[l].label}</button>`).join('')}
          </div>
        </div>

        <div id="talk-pane" class="talk-pane">
          <div id="talk-log" class="talk-log"></div>
          <form id="talk-type" class="talk-type">
            <button type="button" class="icon" id="talk-type-lang" title="입력 언어 바꾸기">🇰🇷</button>
            <input name="q" placeholder="한국어로 입력해도 돼요" autocomplete="off" />
            <button type="submit" class="primary small" title="번역">${icon('send')}</button>
          </form>
          <div class="talk-buttons">
            <button class="mic ko" data-lang="ko">
              <span class="mic-ic">${icon('mic')}</span><b>🇰🇷 한국어</b><small>내가 말하기</small>
            </button>
            <button class="mic partner" data-lang="ja">
              <span class="mic-ic">${icon('mic')}</span><b></b><small></small>
            </button>
          </div>
          <div class="talk-foot">
            <label class="check"><input type="checkbox" id="talk-autospeak" checked /> 번역 자동으로 읽기</label>
            <label class="check hidden" id="talk-aimic-row"><input type="checkbox" id="talk-aimic" /> AI로 받아 적기</label>
            <button class="ghost small" id="talk-clear">대화 지우기</button>
          </div>
          <p class="hint" id="talk-support"></p>
          <p class="ai-state" id="talk-ai"></p>
        </div>

        <div id="photo-pane" class="photo-pane hidden">
          <div class="photo-actions">
            <label class="btn-link primary big">${icon('camera')} 사진 찍기<input type="file" accept="image/*" capture="environment" hidden /></label>
            <label class="btn-link secondary big">${icon('image')} 앨범에서 고르기<input type="file" accept="image/*" hidden /></label>
          </div>
          <p class="hint" id="photo-hint"></p>
          <p class="ai-state" id="photo-ai"></p>
          <div id="photo-result"></div>
        </div>`;

      root.querySelectorAll('.talk-switch button').forEach((b) => b.addEventListener('click', () => {
        root.querySelectorAll('.talk-switch button').forEach((x) => x.classList.toggle('active', x === b));
        $('#talk-pane').classList.toggle('hidden', b.dataset.mode !== 'talk');
        $('#photo-pane').classList.toggle('hidden', b.dataset.mode !== 'photo');
      }));

      try { this.log = JSON.parse(localStorage.getItem('tripToOsaka.talk') || '[]'); } catch { this.log = []; }
      this.renderLog();

      if (!SR && !canRecord()) {
        $('#talk-support').textContent = '이 브라우저는 음성 인식을 지원하지 않아요. 크롬(안드로이드·PC)이나 아이폰 사파리에서 열어주세요. 글자로 입력하면 번역은 돼요.';
        root.querySelectorAll('.mic').forEach((b) => { b.disabled = true; });
      }
      // AI 상태 표시 (로그인하면 GPT 번역)
      const showAi = () => {
        const st = global.AI ? global.AI.status() : 'off';
        const el = $('#talk-ai');
        if (!el) return;
        el.className = `ai-state ${st}`;
        el.innerHTML = st === 'ready' ? '✨ GPT 번역 사용 중'
          : st === 'login' ? '✨ <a href="#" data-act="open-account">로그인</a>하면 GPT로 더 자연스럽게 번역해요'
          : '';
        const aiMic = $('#talk-aimic-row');
        if (aiMic) aiMic.classList.toggle('hidden', !(st === 'ready' && canRecord()));
      };
      this.showAi = showAi;
      global.addEventListener('ai-status', () => { showAi(); this.setPartner && this.setPartner(this.partner); });
      showAi();
      root.querySelectorAll('.mic').forEach((b) => b.addEventListener('click', () => this.toggleListen(b.dataset.lang)));

      let typeLang = 'ko';
      const showTypeLang = () => {
        $('#talk-type-lang').textContent = LANG[typeLang].flag;
        $('#talk-type [name=q]').placeholder = LANG[typeLang].type;
      };
      $('#talk-type-lang').addEventListener('click', () => {
        typeLang = typeLang === 'ko' ? this.partner : 'ko';
        showTypeLang();
      });
      // 상대 언어 (일본어 / 영어)
      this.setPartner = (l) => {
        this.partner = PARTNERS.includes(l) ? l : 'ja';
        localStorage.setItem('tripToOsaka.partnerLang', this.partner);
        const L = LANG[this.partner];
        root.querySelectorAll('[data-partner]').forEach((b) => {
          b.classList.toggle('active', b.dataset.partner === this.partner);
          b.setAttribute('aria-checked', b.dataset.partner === this.partner);
        });
        const btn = $('.mic.partner');
        btn.dataset.lang = this.partner;
        btn.classList.toggle('en', this.partner === 'en');
        btn.querySelector('b').textContent = `${L.flag} ${L.name}`;
        btn.querySelector('small').textContent = L.speaks;
        if (typeLang !== 'ko') typeLang = this.partner;
        showTypeLang();
        $('#photo-hint').textContent = `메뉴판·안내문·표지판의 ${L.label}를 찾아 한국어로 바꿔줘요. 글자가 화면에 크고 반듯하게 나오게 찍으면 잘 읽혀요.`;
        const pa = $('#photo-ai');
        const st = global.AI ? global.AI.status() : 'off';
        pa.className = `ai-state ${st}`;
        pa.innerHTML = st === 'ready' ? '✨ GPT가 사진을 읽고 메뉴 설명·가격까지 정리해줘요'
          : st === 'login' ? '✨ <a href="#" data-act="open-account">로그인</a>하면 GPT가 사진을 훨씬 정확하게 번역해요 (메뉴 설명·가격 포함)' : '';
        this.renderLog();
      };
      root.querySelectorAll('[data-partner]').forEach((b) => b.addEventListener('click', () => {
        if (this.rec) this.rec.stop();
        this.setPartner(b.dataset.partner);
      }));
      this.setPartner(localStorage.getItem('tripToOsaka.partnerLang') || 'ja');
      $('#talk-type').addEventListener('submit', (e) => {
        e.preventDefault();
        unlockSpeech();
        const q = e.target.q.value.trim();
        if (!q) return;
        e.target.q.value = '';
        this.addUtterance(q, typeLang);
      });
      $('#talk-clear').addEventListener('click', () => { this.log = []; this.saveLog(); this.renderLog(); });
      $('#talk-aimic').checked = localStorage.getItem('tripToOsaka.aiMic') === '1';
      $('#talk-aimic').addEventListener('change', (e) => localStorage.setItem('tripToOsaka.aiMic', e.target.checked ? '1' : '0'));

      $('#talk-log').addEventListener('click', (e) => {
        const b = e.target.closest('[data-talk]');
        if (!b) return;
        const item = this.log[+b.dataset.i];
        if (!item) return;
        if (b.dataset.talk === 'speak') speak(item.out, item.to);
        if (b.dataset.talk === 'speak-src') speak(item.text, item.from);
        if (b.dataset.talk === 'big') this.showBig(item);
      });

      root.querySelectorAll('.photo-actions input').forEach((inp) => inp.addEventListener('change', () => {
        const f = inp.files[0]; inp.value = '';
        if (f) this.translatePhoto(f);
      }));
      if (synth) synth.getVoices(); // 목소리 목록 미리 불러오기
    },

    saveLog() { localStorage.setItem('tripToOsaka.talk', JSON.stringify(this.log.slice(-60))); },

    renderLog() {
      const box = $('#talk-log');
      if (!this.log.length) {
        box.innerHTML = `<div class="talk-empty">
          <div class="empty-emoji">💬</div>
          <b>아래 버튼을 누르고 말해보세요</b>
          <span>한국어로 말하면 ${LANG[this.partner || 'ja'].label}로 읽어주고,<br>상대가 ${LANG[this.partner || 'ja'].label}로 말하면 한국어로 바꿔줘요.</span></div>`;
        return;
      }
      box.innerHTML = this.log.map((m, i) => `
        <div class="bubble ${m.from}">
          <div class="b-src">${esc(m.text)} <button class="icon" data-talk="speak-src" data-i="${i}" title="원문 듣기">${icon('volume')}</button></div>
          <div class="b-out" lang="${m.to}">${m.out ? esc(m.out) : m.error ? `<span class="b-err">${esc(m.error)}</span>` : '<span class="dots">번역 중</span>'}</div>
          ${m.out ? `<div class="b-actions">
            <button class="icon" data-talk="speak" data-i="${i}" title="번역 듣기">${icon('volume')}</button>
            ${m.engine === 'ai' ? '<span class="ai-badge" title="GPT 번역">GPT</span>' : ''}
            ${m.to !== 'ko' ? `<button class="ghost small" data-talk="big" data-i="${i}">${icon('expand')} 크게 보여주기</button>` : ''}
          </div>` : ''}
        </div>`).join('');
      box.scrollTop = box.scrollHeight;
      const body = $('#tab-talk'); body.scrollTop = body.scrollHeight;
    },

    async addUtterance(text, from) {
      const item = { text, from, to: from === 'ko' ? this.partner : 'ko', out: '', at: Date.now() };
      this.log.push(item); this.renderLog();
      try {
        const r = await translateEx(text, item.from, item.to);
        item.out = r.text;
        item.engine = r.engine;
        if ($('#talk-autospeak').checked) speak(item.out, item.to);
      } catch (e) {
        item.error = e.message;
      }
      this.saveLog(); this.renderLog();
    },

    rec: null,
    nativeBusy: null,
    async nativeListen(lang) {
      const status = $('#talk-support');
      const btn = $(lang === 'ko' ? '.mic.ko' : '.mic.partner');
      if (this.nativeBusy) {
        const same = this.nativeBusy === lang;
        await Native.SR.stop().catch(() => {});
        if (same) return;
      }
      Native.TTS.stop().catch(() => {});
      try {
        let perm = await Native.SR.checkPermissions();
        if (perm.speechRecognition !== 'granted') perm = await Native.SR.requestPermissions();
        if (perm.speechRecognition !== 'granted') {
          status.textContent = '마이크 권한이 필요해요. 휴대폰 설정 → 애플리케이션 → 오사카 여행 → 권한에서 마이크를 허용해주세요.';
          return;
        }
        this.nativeBusy = lang;
        document.querySelectorAll('.mic').forEach((b) => b.classList.toggle('listening', b === btn));
        status.textContent = lang === 'ko' ? '듣고 있어요… 말을 마치면 자동으로 번역해요' : LANG[lang].listening;
        const avail = Native.SR.available ? await Native.SR.available().catch(() => null) : null;
        if (avail && avail.available === false) throw new Error('Speech recognition service is not available.');
        const r = await Native.SR.start({ language: LANG[lang].code, maxResults: 1, popup: false, partialResults: false });
        const t = (r && r.matches && r.matches[0] || '').trim();
        status.textContent = '';
        if (t) this.addUtterance(t, lang);
      } catch (e) {
        const m = String((e && e.message) || e);
        if (/not available|unavailable|not implemented/i.test(m) && canRecord()) {
          // 휴대폰에 음성 인식 서비스가 없으면 녹음 → AI 받아 적기
          this.nativeBroken = true;
          this.nativeBusy = null;
          btn.classList.remove('listening');
          return this.aiListen(lang);
        }
        status.textContent = /No match|timeout|Speech/i.test(m) ? '말소리가 들리지 않았어요. 다시 눌러서 말해주세요.'
          : /network/i.test(m) ? '음성 인식에 인터넷 연결이 필요해요.'
          : /permission/i.test(m) ? '마이크 권한이 필요해요. 휴대폰 설정에서 허용해주세요.'
          : /busy/i.test(m) ? '잠시 후 다시 눌러주세요.'
          : '음성 인식 오류: ' + m;
      } finally {
        if (this.nativeBusy === lang) this.nativeBusy = null;
        btn.classList.remove('listening');
      }
    },

    // 녹음해서 GPT 로 받아 적기 (휴대폰·브라우저 음성 인식이 없거나 안 될 때, 또는 "AI로 받아 적기"를 켰을 때)
    recorder: null,
    async aiListen(lang) {
      const status = $('#talk-support');
      const btn = $(lang === 'ko' ? '.mic.ko' : '.mic.partner');
      if (this.recorder && this.recorder.active) {
        const same = this.recLang === lang;
        this.recorder.stop();
        if (same) return;
        await new Promise((r) => setTimeout(r, 50));
      }
      if (!aiReady()) {
        const st = global.AI ? global.AI.status() : 'off';
        status.innerHTML = st === 'login'
          ? '이 기기에서는 음성 인식을 바로 쓸 수 없어요. <a href="#" data-act="open-account">로그인</a>하면 AI가 받아 적어줘요. 글자로 입력해도 번역돼요.'
          : '이 기기에서는 음성 인식이 안 돼요. 글자로 입력하면 번역돼요.';
        return;
      }
      if (Native) Native.TTS.stop().catch(() => {});
      if (synth) synth.cancel();
      const rec = new global.AI.Recorder();
      this.recorder = rec; this.recLang = lang;
      document.querySelectorAll('.mic').forEach((b) => b.classList.toggle('listening', b === btn));
      status.textContent = lang === 'ko' ? '듣고 있어요… 말을 마치면 자동으로 번역해요 (한 번 더 누르면 바로 끝)' : LANG[lang].listening;
      let blob;
      try {
        blob = await rec.start();
      } catch (e) {
        btn.classList.remove('listening');
        this.recorder = null;
        status.textContent = /NotAllowed|Permission|denied/i.test(String(e && (e.name || e.message)))
          ? (Native ? '마이크 권한이 필요해요. 휴대폰 설정 → 애플리케이션 → 오사카 여행 → 권한에서 마이크를 허용해주세요.' : '마이크 권한이 꺼져 있어요. 주소창의 자물쇠 아이콘에서 마이크를 허용해주세요.')
          : '마이크를 쓸 수 없어요: ' + ((e && e.message) || e);
        return;
      }
      btn.classList.remove('listening');
      if (this.recorder === rec) this.recorder = null;
      if (!rec.spoke) { status.textContent = '말소리가 들리지 않았어요. 다시 눌러서 말해주세요.'; return; }
      status.textContent = '받아 적는 중…';
      try {
        const t = (await global.AI.transcribe(blob, lang)).trim();
        status.textContent = t ? '' : '말소리를 알아듣지 못했어요. 다시 말해주세요.';
        if (t) this.addUtterance(t, lang);
      } catch (e) {
        status.textContent = e.message || '받아 적기에 실패했어요.';
      }
    },

    toggleListen(lang) {
      const preferAi = aiReady() && canRecord() && ($('#talk-aimic')?.checked || this.nativeBroken || this.webBroken || !SR);
      if (preferAi || (!SR && canRecord())) return this.aiListen(lang);
      if (Native) return this.nativeListen(lang);
      unlockSpeech();
      if (synth) synth.cancel();
      if (this.rec) { const same = this.rec.lang === LANG[lang].code; this.rec.stop(); if (same) return; }
      const rec = new SR();
      rec.lang = LANG[lang].code;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      const btn = $(lang === 'ko' ? '.mic.ko' : '.mic.partner');
      const status = $('#talk-support');
      let finalText = '';
      rec.onstart = () => {
        btn.classList.add('listening');
        status.textContent = lang === 'ko' ? '듣고 있어요… 말을 마치면 자동으로 번역해요' : LANG[lang].listening;
      };
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
          else interim += e.results[i][0].transcript;
        }
        status.textContent = (finalText + interim) || status.textContent;
      };
      rec.onerror = (e) => {
        // 브라우저 음성 인식 서비스가 막혀 있으면 (앱 안 브라우저 등) 다음부터는 AI 받아 적기
        if (['service-not-allowed', 'network', 'language-not-supported'].includes(e.error) && aiReady() && canRecord()) {
          this.webBroken = true;
          status.textContent = '이 브라우저의 음성 인식이 안 돼서 AI 받아 적기로 바꿨어요. 다시 눌러서 말해주세요.';
          return;
        }
        status.textContent = {
          'not-allowed': '마이크 권한이 꺼져 있어요. 주소창의 자물쇠 아이콘에서 마이크를 허용해주세요.',
          'service-not-allowed': '마이크 권한이 꺼져 있어요. 브라우저 설정에서 마이크를 허용해주세요.',
          'no-speech': '말소리가 들리지 않았어요. 다시 눌러서 말해주세요.',
          network: '음성 인식에 인터넷 연결이 필요해요.',
        }[e.error] || `음성 인식 오류: ${e.error}`;
      };
      rec.onend = () => {
        btn.classList.remove('listening');
        if (this.rec === rec) this.rec = null;
        const t = finalText.trim();
        if (t) { status.textContent = ''; this.addUtterance(t, lang); }
        else if (/듣고|聞いて|Listening/.test(status.textContent)) status.textContent = '';
      };
      this.rec = rec;
      try { rec.start(); } catch (e) { status.textContent = '음성 인식을 시작하지 못했어요: ' + e.message; this.rec = null; }
    },

    showBig(item) {
      let d = $('#big-dialog');
      if (!d) {
        d = document.createElement('dialog');
        d.id = 'big-dialog'; d.className = 'big-dialog';
        document.body.appendChild(d);
        d.addEventListener('click', (e) => { if (e.target.closest('[data-big-close]') || e.target === d) d.close(); });
        d.addEventListener('click', (e) => { if (e.target.closest('[data-big-speak]')) speak(d.dataset.text, d.dataset.lang); });
      }
      d.dataset.text = item.out;
      d.dataset.lang = item.to;
      d.innerHTML = `<div class="big-inner">
        <div class="big-text" lang="${item.to}">${esc(item.out)}</div>
        <div class="big-sub">${esc(item.text)}</div>
        <div class="big-actions">
          <button class="secondary" data-big-speak>${icon('volume')} ${LANG[item.to].replay || '다시 듣기'}</button>
          <button class="primary" data-big-close>닫기</button>
        </div></div>`;
      d.showModal();
    },

    // ---------- 사진 번역 ----------
    async translatePhoto(file) {
      if (aiReady()) {
        try { return await this.aiPhoto(file); } catch (e) {
          console.warn('AI 사진 번역 실패, 기기 글자 인식 사용', e);
          this.photoNotice = `GPT 사진 번역 실패 (${e.message}) · 기기 글자 인식으로 대신 읽었어요.`;
        }
      }
      const box = $('#photo-result');
      const lang = this.partner;
      const L = LANG[lang];
      box.innerHTML = `<div class="photo-progress"><div class="bar"><span style="width:5%"></span></div><p>사진을 준비하는 중…</p></div>`;
      const setProg = (pct, msg) => {
        const bar = box.querySelector('.bar span'); if (bar) bar.style.width = Math.max(5, Math.round(pct)) + '%';
        const p = box.querySelector('.photo-progress p'); if (p && msg) p.textContent = msg;
      };
      onOcrProgress = (m) => {
        if (m.status === 'recognizing text') setProg(40 + m.progress * 50, '글자를 읽는 중…');
        else if (/loading|initializ/i.test(m.status)) setProg(5 + (m.progress || 0) * 35, `${L.label} 글자 인식 준비 중… (처음 한 번만 몇 MB를 받아요)`);
      };
      try {
        const canvas = await loadImage(file);
        const lines = await recognize(canvas, lang);
        if (!lines.length) {
          box.innerHTML = `<div class="notice">사진에서 ${L.label} 글자를 찾지 못했어요. 위의 상대 언어가 맞는지 확인하고, 글자가 크고 선명하게 나오도록 가까이에서 다시 찍어보세요.</div>`;
          return;
        }
        setProg(92, '번역하는 중…');
        let outs;
        try {
          const joined = await translate(lines.map((l) => l.text).join('\n'), lang, 'ko');
          outs = joined.split('\n');
          if (outs.length !== lines.length) outs = await Promise.all(lines.map((l) => translate(l.text, lang, 'ko')));
        } catch (e) {
          outs = lines.map(() => '');
          box.dataset.err = e.message;
        }
        // 사진 위에 번호 표시
        const ctx = canvas.getContext('2d');
        const k = canvas.width / 900;
        lines.forEach((l, i) => {
          const { x0, y0, x1, y1 } = l.bbox;
          ctx.fillStyle = 'rgba(255, 90, 78, .16)'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
          ctx.strokeStyle = '#ff5a4e'; ctx.lineWidth = Math.max(2, 2.5 * k); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
          const r = Math.max(11, 13 * k);
          ctx.beginPath(); ctx.arc(x0, y0, r, 0, Math.PI * 2); ctx.fillStyle = '#ff5a4e'; ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(r * 1.1)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(i + 1), x0, y0 + 1);
        });
        const notice = this.photoNotice; this.photoNotice = '';
        box.innerHTML = `${notice ? `<div class="notice">${esc(notice)}</div>` : ''}
          <img class="photo-img" src="${canvas.toDataURL('image/jpeg', 0.85)}" alt="번역한 사진" />
          ${box.dataset.err ? `<div class="notice">${esc(box.dataset.err)}. 인식한 ${L.label}만 보여드려요.</div>` : ''}
          <ol class="ocr-lines">${lines.map((l, i) => `
            <li><span class="n">${i + 1}</span><div>
              <div class="ko">${esc(outs[i] || '')}</div>
              <div class="ja" lang="${lang}">${esc(l.text)}</div></div>
              <button class="icon" data-say="${i}" title="${L.label}로 듣기">${icon('volume')}</button></li>`).join('')}
          </ol>`;
        delete box.dataset.err;
        box.querySelectorAll('[data-say]').forEach((b) => b.addEventListener('click', () => speak(lines[+b.dataset.say].text, lang)));
      } catch (e) {
        console.error(e);
        box.innerHTML = `<div class="notice">${esc(e.message || '사진 번역에 실패했어요')}</div>`;
      }
    },
  };

  // ---------- GPT 사진 번역 ----------
  TalkUI.aiPhoto = async function aiPhoto(file) {
    const box = $('#photo-result');
    const lang = this.partner;
    const L = LANG[lang];
    box.innerHTML = `<div class="photo-progress"><div class="bar"><span style="width:15%"></span></div><p>사진을 준비하는 중…</p></div>`;
    const canvas = await loadImage(file, 1600);
    const url = canvas.toDataURL('image/jpeg', 0.85);
    const bar = box.querySelector('.bar span');
    box.querySelector('p').textContent = '✨ GPT가 사진을 읽고 번역하는 중… (10~30초)';
    let pct = 15;
    const timer = setInterval(() => { pct = Math.min(92, pct + (95 - pct) * 0.06); if (bar) bar.style.width = pct + '%'; }, 500);
    let r;
    try {
      r = await global.AI.call('photo', { image: url.slice(url.indexOf(',') + 1), lang }, { timeout: 70000 });
    } finally { clearInterval(timer); }
    const items = r.items || [];
    box.innerHTML = `
      <img class="photo-img" src="${url}" alt="번역한 사진" />
      <div class="ai-card">
        <div class="ai-card-head"><span class="ai-badge">GPT</span> <b>${esc(r.kind || '사진')}</b></div>
        ${r.summary ? `<p>${esc(r.summary)}</p>` : ''}
      </div>
      ${items.length ? `<ol class="ocr-lines ai">${items.map((it, i) => `
        <li><span class="n">${i + 1}</span><div>
          <div class="ko">${esc(it.ko)}${it.price ? ` <span class="price">${esc(it.price)}</span>` : ''}</div>
          ${it.note ? `<div class="note">${esc(it.note)}</div>` : ''}
          <div class="ja" lang="${lang}">${esc(it.original)}</div></div>
          ${it.original ? `<button class="icon" data-say="${i}" title="${L.label}로 듣기">${icon('volume')}</button>` : ''}</li>`).join('')}
      </ol>` : `<div class="notice">사진에서 읽을 글자를 찾지 못했어요. 글자가 크고 선명하게 나오도록 다시 찍어보세요.</div>`}`;
    box.querySelectorAll('[data-say]').forEach((b) => b.addEventListener('click', () => speak(items[+b.dataset.say].original, lang)));
  };

  global.Translate = { translate, translateEx, speak, recognize, TalkUI, native: !!Native, supported: { speech: !!SR, tts: !!(synth || Native) } };
})(window);
