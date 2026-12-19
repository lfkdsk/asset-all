import { timingSafeEqual } from 'node:crypto';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createServer } from './server.js';
import { BatchInputError, DeleteInputError, createTools } from './tools.js';
import { github } from './github.js';

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function handle(request, env, connect = github) {
  const key = env.MUSE_KEY;
  if (!key || key.length < 32) return json({ error: 'unconfigured' }, 503);
  const supplied = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer ' + key);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return json({ error: 'unauthorized' }, 401);
  }
  if (request.method !== 'POST') return json({ error: 'post_required' }, 405);
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return json({ error: 'json_required' }, 415);
  }
  const path = new URL(request.url).pathname.slice(1);
  const options = { write: env.ASSET_WRITE === '1', base: env.ASSET_BASE };
  try {
    // Discovery and validation do not require access to private data.
    const backend = () => connect(env.ASSET_REPO, env.ASSET_BRANCH ?? 'main', env.ASSET_TOKEN);
    const store = {
      load: () => backend().load(),
      trash: (...args) => backend().trash(...args),
      save: (...args) => backend().save(...args),
    };
    if (path === 'mcp') {
      const server = createServer(store, options);
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined, enableJsonResponse: true,
      });
      await server.connect(transport);
      const response = await transport.handleRequest(request);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    }
    const tool = createTools(store, options).get(path);
    if (!tool) return json({ error: 'unknown_or_disabled' }, 404);
    const input = tool.inputSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return json({ error: 'invalid_input' }, 400);
    return json(await tool.execute(input.data));
  } catch (error) {
    if (error instanceof DeleteInputError) return json({ error: 'invalid_delete', message: error.message }, 400);
    if (error instanceof BatchInputError) return json({ error: 'invalid_batch', message: error.message }, 400);
    if (error.message === 'write_disabled') return json({ error: 'write_disabled' }, 403);
    if (/版本已变化|GitHub PATCH (409|422)/.test(error.message)) {
      return json({ error: 'revision_conflict' }, 409);
    }
    return json({ error: 'asset_service_unavailable' }, 502);
  }
}

export default { fetch: (request, env) => handle(request, env) };
