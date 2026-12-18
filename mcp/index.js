import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { github } from './github.js';
import { createServer } from './server.js';

const { ASSET_REPO, ASSET_BRANCH = 'main', ASSET_TOKEN, ASSET_WRITE, ASSET_BASE } = process.env;
const store = github(ASSET_REPO, ASSET_BRANCH, ASSET_TOKEN);
const server = createServer(store, { write: ASSET_WRITE === '1', base: ASSET_BASE });
await server.connect(new StdioServerTransport());
