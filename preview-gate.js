'use strict';
const crypto = require('node:crypto');

// Set PREVIEW_UNLOCK_PASSWORD in Render to enable the preparation gate.
// Remove it when the portal is ready for normal use.
module.exports = function previewGate(password) {
  const secret = crypto.randomBytes(32);
  const attempts = new Map();
  const lifetime = 12 * 60 * 60 * 1000;
  function equal(a, b) {
    const digest = value => crypto.createHash('sha256').update(String(value)).digest();
    return crypto.timingSafeEqual(digest(a), digest(b));
  }
  function sign(value) {
    return crypto.createHmac('sha256', secret).update(value).digest('hex');
  }
  function authorized(req) {
    const cookie = (req.headers.cookie || '').split(';').map(s => s.trim())
      .find(s => s.startsWith('portal_preview='));
    if (!cookie) return false;
    const [expiry, signature] = cookie.slice('portal_preview='.length).split('.');
    return /^\d+$/.test(expiry) && Number(expiry) > Date.now() &&
      Number(expiry) <= Date.now() + lifetime && equal(signature, sign(expiry));
  }
  function page(res, error = '', status = 200) {
    res.status(status).type('html').send(`<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>現場ポータル｜準備中</title><style>body{margin:0;background:#f4f6f8;color:#17202a;font-family:system-ui,sans-serif}main{max-width:400px;margin:12vh auto;padding:28px;background:white;border-radius:16px}input,button{box-sizing:border-box;width:100%;padding:12px;margin-top:12px;font:inherit;border:1px solid #aaa;border-radius:8px}button{background:#17365d;color:white}p{line-height:1.7}.error{color:#b42318}@media(max-width:480px){main{margin:10vh 16px}}</style></head><body><main><h1>現場ポータル</h1><p>ただいま準備中です。<br>確認する方は解除パスを入力してください。</p><p lang="vi">Đang chuẩn bị. Vui lòng nhập mật khẩu để tiếp tục.</p><form method="post" action="/__preview/unlock"><label for="password">解除パス / Mật khẩu</label><input id="password" name="password" type="password" required maxlength="128" autocomplete="off"><button type="submit">解除して進む / Tiếp tục</button></form><p class="error" role="status">${error}</p></main></body></html>`);
  }
  return function(req, res, next) {
    if (!password) return next();
    res.set('Cache-Control', 'no-store');
    if (req.path === '/__preview/unlock' && req.method === 'POST') {
      const now = Date.now();
      for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
      const key = req.ip;
      if (!attempts.has(key) && attempts.size >= 10000) {
        res.set('Retry-After', '900');
        return page(res, '少し待ってから再試行してください。', 429);
      }
      const attempt = attempts.get(key) || {count: 0, until: now + 15 * 60 * 1000};
      if (attempt.count >= 10) {
        res.set('Retry-After', String(Math.ceil((attempt.until - now) / 1000)));
        return page(res, '15分ほど待ってから再試行してください。', 429);
      }
      attempt.count++;
      attempts.set(key, attempt);
      if (typeof req.body?.password !== 'string' || !equal(req.body.password, password)) {
        return page(res, '解除パスが違います。 / Mật khẩu không đúng.', 401);
      }
      attempts.delete(key);
      const expiry = String(now + lifetime);
      res.cookie('portal_preview', expiry + '.' + sign(expiry), {
        httpOnly: true, secure: true, sameSite: 'strict', path: '/', maxAge: lifetime
      });
      return res.redirect(303, '/');
    }
    if (authorized(req)) return next();
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ok: false, error: '先に準備中画面の解除パスを入力してください。'});
    }
    return page(res);
  };
};
