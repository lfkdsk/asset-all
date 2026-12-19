import { api, installation, accessToken, open, seal, hash, random } from './app-auth.js';
import { handle } from './worker.js';
import { github } from './github.js';

const headers = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
  'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://github.com",
};

function page(body, status = 200, extra = {}) {
  return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Muse · 资产总览</title>
<style>
body{font:16px/1.65 system-ui;color:#17243a;background:#f2f5fa;margin:0}
main{max-width:480px;margin:8vh auto;padding:30px;background:white;border-radius:22px}
small,a{color:#1762bb}h1{font-size:25px;margin:12px 0}p{color:#4f5f76}
button,.action,input{border-radius:11px;padding:12px;width:100%;font:inherit;box-sizing:border-box}
button,.action{display:block;text-align:center;background:#1264cc;color:white;border:0;margin:14px 0;text-decoration:none;cursor:pointer}
input{border:1px solid #ccd4de;background:#f5f7fb;font:14px monospace}.danger{color:#aa2230;background:#fff1f1}
</style><main><small>资产总览　/　AI 连接器</small><h1>Muse · 访问管理</h1>
${body}<p><a href="https://assets.lfkdsk.org/">返回资产总览</a></p></main></html>`,
    { status, headers: { ...headers, ...extra } });
}

function cookie(payload, env) {
  const seconds = 600;
  const value = seal({ ...payload, until: Date.now() + seconds * 1000 }, env.APP_VAULT_KEY);
  return { 'Set-Cookie': `__Host-muse=${value}; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age=${seconds}` };
}

function session(request, env) {
  const value = request.headers.get('cookie')?.match(/(?:^|; *)__Host-muse=([^;]+)/)?.[1];
  if (value) {
    try {
      const data = open(value, env.APP_VAULT_KEY);
      if (data.until > Date.now()) return data;
    } catch { /* expired or invalid */ }
  }
  return {};
}

const redirect = (location, extra = {}) => new Response(null, {
  status: 303, headers: { ...headers, Location: location, ...extra },
});
const denied = () => page('<p>授权已过期或账号不匹配。</p><a href="/manage">重新验证</a>', 403);
const button = (action, label, cls = '') =>
  `<form method="post" action="/manage/${action}"><button class="${cls}">${label}</button></form>`;

function permissions(app, binding) {
  if (binding.writeGrant) {
    return `<p><b>已允许 Muse 增删和修改资产</b> · 也可将指定快照移至回收站</p>
${button('disable-write', '关闭写入，恢复只读', 'danger')}`;
  }
  return `<p><b>当前只读</b> · 开启后，持有当前密钥的客户端都可新增、修改或删除账户和子项，也可将指定快照移至回收站。</p>
<details open><summary>首次开启写入</summary>
<ol><li><a target="_blank" rel="noopener" href="https://github.com/settings/apps/${app.slug}/permissions">打开 GitHub App 权限</a>，将 Repository permissions 下的 Contents 改为 Read and write，保存。</li>
<li>在<a target="_blank" rel="noopener" href="https://github.com/settings/installations/${binding.id}">安装设置</a>中确认权限变更。只选择资产仓库。</li></ol></details>
${button('enable-write', '验证权限并允许 Muse 修改资产')}`;
}

async function manage(request, env, db, url, send) {
  const { origin, pathname, searchParams } = url;
  const auth = session(request, env);
  const saved = await db.get('app');
  const repo = env.ASSET_REPO ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error('config');
  const code = searchParams.get('code');
  const valid = kind => auth.kind === kind && code && auth.state === searchParams.get('state');
  const owner = () => redirect('/manage', cookie({ kind: 'owner' }, env));
  if (request.method === 'GET' && pathname === '/manage/register' && !saved) {
    if (!valid('register') || !/^[\w-]+$/.test(code)) return denied();
    const data = await api('app-manifests/' + code + '/conversions', null, {}, send);
    if (String(data.owner.id) !== env.OWNER_ID || data.permissions.contents !== 'read' ||
        !data.pem || !data.client_secret || !/^[\w-]+$/.test(data.slug)) return denied();
    const { id, slug, client_id, client_secret, pem } = data;
    if (await db.get('app')) return denied();
    await db.put('app', seal({ id, slug, client_id, client_secret, pem }, env.APP_VAULT_KEY));
    return owner();
  }
  if (!saved) {
    if (pathname !== '/manage' || request.method !== 'GET') return denied();
    const state = random();
    const manifest = {
      name: 'Asset Muse ' + state.slice(0, 10), url: 'https://assets.lfkdsk.org/',
      public: false, hook_attributes: { url: origin + '/hooks', active: false },
      redirect_url: origin + '/manage/register', callback_urls: [origin + '/manage/login'],
      setup_url: origin + '/manage', default_permissions: { contents: 'read' },
    };
    return page(`<p>首次使用需在 GitHub 创建私人应用。请用仓库所有者账号操作，随后只勾选你的资产仓库。</p>
<form action="https://github.com/settings/apps/new?state=${state}" method="post">
<input type="hidden" name="manifest" value='${JSON.stringify(manifest)}'>
<button>在 GitHub 创建只读应用</button></form>`, 200, cookie({ kind: 'register', state }, env));
  }
  const app = open(saved, env.APP_VAULT_KEY);
  const redirect_uri = origin + '/manage/login';
  if (request.method === 'GET' && pathname === '/manage/login') {
    if (!valid('login')) return denied();
    const result = await api('oauth', null, {
      client_id: app.client_id, client_secret: app.client_secret, code, redirect_uri,
    }, send);
    if (!result.access_token) return denied();
    const user = await api('user', result.access_token, null, send);
    if (String(user.id) !== env.OWNER_ID) return denied();
    return owner();
  }
  if (auth.kind !== 'owner') {
    if (pathname !== '/manage' || request.method !== 'GET') return denied();
    const state = random();
    const query = new URLSearchParams({ client_id: app.client_id, redirect_uri, state });
    return redirect('https://github.com/login/oauth/authorize?' + query, cookie({ kind: 'login', state }, env));
  }
  const binding = await db.get('binding');
  const install = `https://github.com/apps/${app.slug}/installations/new`;
  if (request.method === 'GET' && pathname === '/manage') {
    const view = binding?.digest
      ? `<p>已连接 · ${repo}</p>${permissions(app, binding)}<label>MCP 地址<input readonly value="${origin}/mcp"></label>
<p>重新生成后旧密钥立即失效，新密钥默认只读。断开连接将拒绝 Muse 的后续请求。</p>
${button('rotate', '重新生成密钥')}${button('disconnect', '断开连接', 'danger')}`
      : `<p>只勾选 <b>${repo}</b>，允许读取仓库内容。安装后回到此页，生成 Muse 专用密钥。</p>
<a class="action" href="${install}">1　选择 GitHub 仓库</a>
${button('connect', '2　验证安装并生成密钥')}`;
    return page(view + '<a href="https://github.com/settings/installations">在 GitHub 管理安装或卸载</a>');
  }
  if (request.method !== 'POST' || request.headers.get('Origin') !== origin) return denied();
  if (pathname === '/manage/disconnect') {
    await db.put('binding', { disconnected: true });
    return redirect('/manage');
  }
  if (binding?.digest && pathname === '/manage/disable-write') {
    await db.put('binding', { id: binding.id, digest: binding.digest });
    return redirect('/manage');
  }
  if (binding?.digest && pathname === '/manage/enable-write') {
    try {
      const id = await installation(app, env, send, true);
      if (id !== binding.id) return page('<p>安装已变更，请断开后重新连接。</p>', 409);
      await accessToken(app, id, env, send, true);
    } catch {
      return page('<p>无法确认 GitHub 写入权限，未更改设置。请确认 Contents 已设为 Read and write，并批准安装权限变更。</p><a href="/manage">返回检查</a>', 409);
    }
    // A disconnect or key change during GitHub verification must win.
    const current = await db.get('binding');
    if (current?.digest !== binding.digest || current.writeGrant !== binding.writeGrant) return denied();
    await db.put('binding', { ...binding, writeGrant: random() });
    return redirect('/manage');
  }
  if (pathname !== (binding?.digest ? '/manage/rotate' : '/manage/connect')) return denied();
  let id;
  try {
    id = await installation(app, env, send);
    const token = await accessToken(app, id, env, send);
    await api('repos/' + repo + '/contents/snapshots/index.json', token, null, send);
  } catch {
    return page(`<p>未能验证只读访问。请确认选择了 Only select repositories 并授权 ${repo}，且已有快照。</p>
<a href="/manage">返回重试</a>`, 409);
  }
  const key = random();
  await db.put('binding', { id, digest: hash(key) });
  return page(`<p>已连接 · ${repo} · 当前只读。请把密钥保存到 Muse 的 MUSE_ASSET_KEY，认证方式选 Bearer。</p>
<label>Streamable HTTP 地址<input readonly value="${origin}/mcp"></label>
<label>专用密钥（仅本次显示）<input readonly value="${key}"></label>
<p>请勿将密钥粘贴到对话中。</p><a href="/manage">完成并管理写入权限</a>`);
}

export async function serve(request, env, db, send = fetch) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/manage')) {
    try { return await manage(request, env, db, url, send); }
    catch { return page('<p>GitHub 授权未完成。</p><a href="/manage">返回重试</a>', 502); }
  }
  const binding = await db.get('binding');
  if (!binding && env.MUSE_KEY) {
    // The bootstrap key can discover tools, but has no repository credentials.
    return handle(request, { MUSE_KEY: env.MUSE_KEY });
  }
  const supplied = request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!supplied || !binding?.digest || hash(supplied) !== binding.digest) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  async function requireWrite() {
    const current = await db.get('binding');
    if (!binding.writeGrant || current?.digest !== binding.digest ||
        current.writeGrant !== binding.writeGrant) throw Error('write_disabled');
  }
  async function writableStore() {
    await requireWrite();
    const app = open(await db.get('app'), env.APP_VAULT_KEY);
    let token;
    try {
      token = await accessToken(app, binding.id, env, send, true);
    } catch (error) {
      if (/^(permission|github_(403|404|422))$/.test(error.message)) throw Error('write_disabled');
      throw error;
    }
    const guarded = async (url, options) => {
      await requireWrite();
      return send(url, options);
    };
    return github(env.ASSET_REPO, env.ASSET_BRANCH ?? 'main', token, guarded);
  }
  return handle(request, { MUSE_KEY: supplied, ASSET_WRITE: binding.writeGrant ? '1' : '0' }, () => ({
    async load() {
      const app = open(await db.get('app'), env.APP_VAULT_KEY);
      const token = await accessToken(app, binding.id, env, send);
      return github(env.ASSET_REPO, env.ASSET_BRANCH ?? 'main', token, send).load();
    },
    async save(state, snapshot, options) {
      return (await writableStore()).save(state, snapshot, options);
    },
    async trash(state, filename) {
      return (await writableStore()).trash(state, filename);
    },
  }));
}
