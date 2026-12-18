import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createTools } from './tools.js';

export function createServer(store, options) {
  const server = new McpServer({ name: 'asset-all', version: '1.0.0' });
  for (const [name, { execute, ...config }] of createTools(store, options)) {
    server.registerTool(name, config, async args => {
      try {
        const result = await execute(args);
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error.message }] };
      }
    });
  }
  return server;
}
