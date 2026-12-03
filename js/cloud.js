/* 로그인 · 친구 · 여행 공유 · 파일 저장 (Supabase)
 * js/config.js 에 Supabase 정보가 없으면 Cloud.configured === false 이고, 앱은 이 기기 전용 모드로 동작합니다.
 */
(function (global) {
  'use strict';

  const cfg = global.TRIP_CONFIG || {};
  const configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
  const BUCKET = 'trip-files';
  // 아이디로 로그인하기 위해 내부적으로 쓰는 이메일 주소 (실제로 메일이 가지 않음)
  const idToEmail = (id) => `${id.toLowerCase()}@users.triptoosaka.app`;
  const ID_RULE = /^[a-z0-9_]{3,20}$/;

  let client = null;
  let user = null;
  let profile = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Supabase 라이브러리를 불러오지 못했어요'));
      document.head.appendChild(s);
    });
  }

  function check(res, msg) {
    if (res.error) {
      console.error(msg, res.error);
      throw new Error(`${msg}: ${res.error.message}`);
    }
    return res.data;
  }

  function friendlyAuthError(err) {
    const m = (err && err.message) || '';
    if (/Invalid login credentials/i.test(m)) return '아이디 또는 비밀번호가 맞지 않아요. 처음이라면 위의 "회원가입" 탭에서 먼저 가입해주세요';
    if (/already registered|already exists/i.test(m)) return '이미 사용 중인 아이디예요';
    if (/Password should be/i.test(m)) return '비밀번호는 6자 이상이어야 해요';
    if (/Email not confirmed/i.test(m)) return '이메일 확인 설정이 켜져 있어요. README의 설정 방법을 확인해주세요';
    if (/duplicate key.*username/i.test(m) || /Database error saving new user/i.test(m)) return '이미 사용 중인 아이디예요';
    return m || '알 수 없는 오류';
  }

  async function loadProfile() {
    if (!user) { profile = null; return null; }
    const res = await client.from('profiles').select('id, username, display_name').eq('id', user.id).maybeSingle();
    profile = res.data || null;
    return profile;
  }

  const Cloud = {
    configured,
    get user() { return user; },
    get profile() { return profile; },
    get client() { return client; },

    async init(onAuthChange) {
      if (!configured) return;
      if (!global.supabase) await loadScript(SDK_URL);
      client = global.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
      const { data } = await client.auth.getSession();
      user = data.session ? data.session.user : null;
      await loadProfile();
      client.auth.onAuthStateChange(async (event, session) => {
        const prev = user && user.id;
        user = session ? session.user : null;
        if ((user && user.id) !== prev) {
          await loadProfile();
          onAuthChange && onAuthChange(user);
        }
      });
    },

    // ---------- 계정 ----------
    async signUp(id, password, displayName) {
      id = (id || '').trim().toLowerCase();
      if (!ID_RULE.test(id)) throw new Error('아이디는 영문 소문자·숫자·_ 3~20자로 만들어주세요');
      const exists = await client.from('profiles').select('id').eq('username', id).maybeSingle();
      if (exists.data) throw new Error('이미 사용 중인 아이디예요');
      const res = await client.auth.signUp({
        email: idToEmail(id), password,
        options: { data: { username: id, display_name: displayName || id } },
      });
      if (res.error) throw new Error(friendlyAuthError(res.error));
      if (!res.data.session) throw new Error('가입은 됐지만 로그인되지 않았어요. Supabase에서 "Confirm email"을 꺼주세요 (README 참고)');
      user = res.data.user;
      await loadProfile();
      return profile;
    },

    async signIn(id, password) {
      id = (id || '').trim().toLowerCase();
      const res = await client.auth.signInWithPassword({ email: idToEmail(id), password });
      if (res.error) throw new Error(friendlyAuthError(res.error));
      user = res.data.user;
      await loadProfile();
      return profile;
    },

    async changePassword(pw) {
      if (!pw || pw.length < 6) throw new Error('비밀번호는 6자 이상이어야 해요');
      const res = await client.auth.updateUser({ password: pw });
      if (res.error) throw new Error(friendlyAuthError(res.error));
    },

    async signOut() { await client.auth.signOut(); user = null; profile = null; },

    // ---------- 친구 ----------
    async listFriends() {
      const rows = check(await client.from('friendships').select(
        'requester, addressee, status, created_at,'
        + ' req:profiles!friendships_requester_fkey(id, username, display_name),'
        + ' adr:profiles!friendships_addressee_fkey(id, username, display_name)',
      ), '친구 목록을 불러오지 못했어요');
      const me = user.id;
      const out = { friends: [], incoming: [], outgoing: [] };
      rows.forEach((r) => {
        const other = r.requester === me ? r.adr : r.req;
        if (!other) return;
        if (r.status === 'accepted') out.friends.push(other);
        else if (r.addressee === me) out.incoming.push(other);
        else out.outgoing.push(other);
      });
      return out;
    },

    async requestFriend(id) {
      id = (id || '').trim().toLowerCase().replace(/^@/, '');
      if (!id) throw new Error('친구 아이디를 입력해주세요');
      if (profile && id === profile.username) throw new Error('나 자신은 친구로 추가할 수 없어요');
      const target = check(await client.from('profiles').select('id, username, display_name').eq('username', id).maybeSingle(), '사용자 검색 실패');
      if (!target) throw new Error(`'${id}' 아이디를 찾을 수 없어요`);
      // 상대가 이미 나에게 요청을 보냈다면 바로 수락
      const reverse = await client.from('friendships').select('status').eq('requester', target.id).eq('addressee', user.id).maybeSingle();
      if (reverse.data) {
        if (reverse.data.status !== 'accepted') await this.acceptFriend(target.id);
        return { target, accepted: true };
      }
      const res = await client.from('friendships').insert({ requester: user.id, addressee: target.id });
      if (res.error && !/duplicate/i.test(res.error.message)) throw new Error('친구 요청 실패: ' + res.error.message);
      return { target, accepted: false };
    },

    async acceptFriend(otherId) {
      check(await client.from('friendships').update({ status: 'accepted' }).eq('requester', otherId).eq('addressee', user.id), '친구 수락 실패');
    },

    async removeFriend(otherId) {
      check(await client.from('friendships').delete().or(
        `and(requester.eq.${user.id},addressee.eq.${otherId}),and(requester.eq.${otherId},addressee.eq.${user.id})`,
      ), '친구 삭제 실패');
    },

    // ---------- 여행 ----------
    async listTrips() {
      const rows = check(await client.from('trip_members')
        .select('role, trips(id, title, owner_id, updated_at, owner:profiles!trips_owner_id_fkey(username, display_name))')
        .eq('user_id', user.id), '여행 목록을 불러오지 못했어요');
      return rows.filter((r) => r.trips).map((r) => ({ ...r.trips, role: r.role }))
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    },

    async createTrip(title, data) {
      return check(await client.from('trips').insert({ owner_id: user.id, title, data, updated_by: user.id })
        .select('id, title, data, version, owner_id').single(), '여행 만들기 실패');
    },

    async loadTrip(id) {
      return check(await client.from('trips').select('id, title, data, version, owner_id, updated_by').eq('id', id).single(), '여행을 불러오지 못했어요');
    },

    /** baseVersion이 서버와 같을 때만 저장. 다르면 { conflict: true } */
    async saveTrip(id, title, data, baseVersion) {
      const res = await client.from('trips')
        .update({ title, data, version: baseVersion + 1, updated_at: new Date().toISOString(), updated_by: user.id })
        .eq('id', id).eq('version', baseVersion)
        .select('version');
      if (res.error) throw new Error('저장 실패: ' + res.error.message);
      if (!res.data || !res.data.length) return { conflict: true };
      return { ok: true, version: res.data[0].version };
    },

    async deleteTrip(id) { check(await client.from('trips').delete().eq('id', id), '여행 삭제 실패'); },

    async listMembers(tripId) {
      return check(await client.from('trip_members').select('role, user_id, profiles(username, display_name)').eq('trip_id', tripId), '멤버 목록 실패')
        .map((m) => ({ id: m.user_id, role: m.role, username: m.profiles && m.profiles.username, display_name: m.profiles && m.profiles.display_name }));
    },
    async addMember(tripId, userId) { check(await client.from('trip_members').insert({ trip_id: tripId, user_id: userId, role: 'editor' }), '멤버 추가 실패'); },
    async removeMember(tripId, userId) { check(await client.from('trip_members').delete().eq('trip_id', tripId).eq('user_id', userId), '멤버 내보내기 실패'); },

    subscribeTrip(id, onUpdate) {
      const ch = client.channel('trip-' + id)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'trips', filter: `id=eq.${id}` }, (p) => onUpdate(p.new))
        .subscribe();
      return () => client.removeChannel(ch);
    },

    // ---------- 파일 ----------
    filePath(tripId, fileId, name) {
      const ext = ((name || '').match(/\.([A-Za-z0-9]{1,8})$/) || [, 'bin'])[1].toLowerCase();
      return `${tripId}/${fileId}.${ext}`;
    },

    async uploadFile(tripId, fileId, file) {
      const path = this.filePath(tripId, fileId, file.name);
      check(await client.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: true }), '파일 업로드 실패');
      await client.from('trip_files').insert({ id: fileId, trip_id: tripId, path, name: file.name, mime: file.type, size: file.size });
      return path;
    },

    async fileUrl(tripId, fileId, name) {
      const data = check(await client.storage.from(BUCKET).createSignedUrl(this.filePath(tripId, fileId, name), 60 * 60), '파일 열기 실패');
      return data.signedUrl;
    },

    async deleteFile(tripId, fileId, name) {
      await client.storage.from(BUCKET).remove([this.filePath(tripId, fileId, name)]);
      await client.from('trip_files').delete().eq('id', fileId);
    },
  };

  global.Cloud = Cloud;
})(window);
