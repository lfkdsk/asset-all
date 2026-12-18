import { createCipheriv, createDecipheriv, createHash, randomBytes, sign } from 'node:crypto';

export const random = () => randomBytes(32).toString('hex');
export const hash = text => createHash('sha256').update(Buffer.from(text)).digest('hex');

export function seal(value, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(secret, 'hex'), iv);
  const data = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(value))), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function open(encoded, secret) {
  const data = Buffer.from(encoded, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', Buffer.from(secret, 'hex'), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString());
}

export async function api(path, token, body, request = fetch) {
  const res = await request(path === 'oauth' ? 'https://github.com/login/oauth/access_token'
    : 'https://api.github.com/' + path, {
    method: body ? 'POST' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(15000),
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'asset-all-muse',
      ...(path === 'oauth' ? { Accept: 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw Error('github_' + res.status);
  return res.json();
}

export function jwt(app) {
  const now = Math.floor(Date.now() / 1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const data = encode({ alg: 'RS256', typ: 'JWT' }) + '.' +
    encode({ iat: now - 60, exp: now + 480, iss: app.client_id });
  return data + '.' + sign('RSA-SHA256', Buffer.from(data), app.pem).toString('base64url');
}

export async function installation(app, env, request, write = false) {
  const info = await api('repos/' + env.ASSET_REPO + '/installation', jwt(app), null, request);
  if (String(info.account.id) !== env.OWNER_ID || info.app_id !== app.id ||
      info.repository_selection !== 'selected' || info.suspended_at ||
      !['read', 'write'].includes(info.permissions.contents) ||
      (write && info.permissions.contents !== 'write')) throw Error('installation');
  return info.id;
}

export async function accessToken(app, id, env, request, write = false) {
  const contents = write ? 'write' : 'read';
  const result = await api('app/installations/' + id + '/access_tokens', jwt(app), {
    repository_ids: [Number(env.REPO_ID)], permissions: { contents },
  }, request);
  if (!result.token || result.permissions?.contents !== contents) throw Error('permission');
  return result.token;
}
