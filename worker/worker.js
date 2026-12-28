// 휴무계획표 서버 (Cloudflare Workers)
// 하는 일: 매장 코드·관리자 번호 확인(둘 다 전용 링크에 담겨 옴), 근무표 저장·불러오기
// 필요한 설정 (Cloudflare 화면에서 넣음):
//   KV 연결 이름: DB
//   변수: STORE_CODE(매장 코드 4자리), ADMIN_CODE(관리자 번호)
//   선택: ALLOW_ORIGIN(예: https://ghdwnd2-droid.github.io)

const json = (obj, status, cors) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...cors } });

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allow = (env.ALLOW_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
    const okOrigin = !allow.length || allow.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allow.length ? (okOrigin ? origin : allow[0]) : '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'not_found' }, 404, cors);
    if (!okOrigin) return json({ error: 'forbidden' }, 403, cors);

    let b;
    try { b = await req.json(); } catch (e) { return json({ error: 'bad_request' }, 400, cors); }
    if (!b || typeof b !== 'object') return json({ error: 'bad_request' }, 400, cors);

    // 맞지 않는 번호로 여러 번 열면 한 시간 동안 막음
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    const failKey = 'fail:' + ip;
    const fails = Number(await env.DB.get(failKey)) || 0;
    if (fails >= 10) return json({ error: 'locked' }, 429, cors);
    const fail = async () => {
      await env.DB.put(failKey, String(fails + 1), { expirationTtl: 3600 });
      return json({ error: 'wrong_code' }, 401, cors);
    };

    if (!env.STORE_CODE || String(b.code || '') !== String(env.STORE_CODE)) return fail();
    const isAdmin = !!env.ADMIN_CODE && String(b.admin || '') === String(env.ADMIN_CODE);
    const path = new URL(req.url).pathname;

    if (path === '/load') {
      const d = await env.DB.get('data');
      return json({ data: d ? JSON.parse(d) : null }, 200, cors);
    }

    if (path === '/save') {
      if (!isAdmin) return fail();
      const text = JSON.stringify(b.data || null);
      if (!b.data || !b.data.months || !b.data.set || text.length > 400000) return json({ error: 'bad_request' }, 400, cors);
      await env.DB.put('data', text);
      return json({ ok: true, savedAt: Date.now() }, 200, cors);
    }

    return json({ error: 'not_found' }, 404, cors);
  },
};
