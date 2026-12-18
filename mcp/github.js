// Pin every read to one commit. Publish both files with one fast-forward.
export function github(repo, branch, token, request = fetch) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '') || !token || !branch) {
    throw Error('请设置 ASSET_REPO=owner/repo、ASSET_TOKEN 和有效分支');
  }
  const ref = branch.split('/').map(encodeURIComponent).join('/');
  async function api(path, method = 'GET', data) {
    const res = await request(`https://api.github.com/repos/${repo}/${path}`, {
      method, redirect: 'manual', signal: AbortSignal.timeout(20000),
      headers: { 'User-Agent': 'asset-all-mcp', Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw Error(`GitHub ${method} ${res.status}，请检查权限并重新读取最新快照`);
    return res.json();
  }

  async function load() {
    const { sha, commit } = await api('commits/' + encodeURIComponent(branch));
    const tree = commit.tree.sha;
    const listing = await api('git/trees/' + tree + '?recursive=1');
    if (listing.truncated) throw Error('仓库文件列表不完整');
    const paths = new Set(listing.tree.map(f => f.path));
    async function read(path) {
      if (!paths.has(path)) return [];
      const data = await api('contents/' + path + '?ref=' + sha);
      if (data.encoding !== 'base64') throw Error('无法读取 ' + path);
      return JSON.parse(Buffer.from(data.content, 'base64').toString());
    }
    const index = await read('snapshots/index.json');
    const files = [...paths].filter(p => /^snapshots\/\d{4}-\d\d-\d\d_[\w-]+\.json$/.test(p));
    const filenames = new Set(files.map(p => p.slice('snapshots/'.length)));
    if (!Array.isArray(index) || files.length !== index.length ||
        new Set(index.map(e => e.filename)).size !== files.length ||
        index.some(e => !filenames.has(e.filename) || e.date !== e.filename.slice(0, 10))) {
      throw Error('快照与 index.json 不一致，请先核对数据仓库中的索引');
    }
    const history = index.slice().sort((a,b) => a.date.localeCompare(b.date));
    const last = history.at(-1);
    const [snapshot, units] = await Promise.all([
      last && read('snapshots/' + last.filename), read('config/custom-units.json'),
    ]);
    if (last && (snapshot.version !== 1 || !Array.isArray(snapshot.items))) throw Error('快照格式错误');
    return { sha, tree, index, history, snapshot, units };
  }

  async function save(state, snapshot) {
    const { snapshotDate: date, id, totalInBase, baseCurrency } = snapshot;
    const filename = date + '_' + id + '.json';
    const entry = { date, totalInBase, baseCurrency, filename };
    const file = (name, value) => ({
      path: 'snapshots/' + name, mode: '100644', type: 'blob',
      content: JSON.stringify(value, null, 2),
    });
    const tree = await api('git/trees', 'POST', {
      base_tree: state.tree,
      tree: [file(filename, snapshot), file('index.json', [...state.index, entry])],
    });
    const commit = await api('git/commits', 'POST', {
      message: 'snapshot: ' + date, tree: tree.sha, parents: [state.sha],
    });
    await api('git/refs/heads/' + ref, 'PATCH', { sha: commit.sha, force: false });
    return { ...entry, revision: commit.sha };
  }
  return { load, save };
}
