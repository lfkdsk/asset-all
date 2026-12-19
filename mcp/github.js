// Pin every read to one commit. Publish all changes with one fast-forward.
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
    const blobs = new Map(listing.tree.map(f => [f.path, f]));
    return { sha, tree, index, history, snapshot, units, blobs };
  }

  async function publish(state, changes, index, message) {
    const tree = await api('git/trees', 'POST', {
      base_tree: state.tree,
      tree: [...changes, { path: 'snapshots/index.json', mode: '100644', type: 'blob',
        content: JSON.stringify(index, null, 2) }],
    });
    const commit = await api('git/commits', 'POST', {
      message, tree: tree.sha, parents: [state.sha],
    });
    await api('git/refs/heads/' + ref, 'PATCH', { sha: commit.sha, force: false });
    return commit.sha;
  }

  async function save(state, snapshot, { replaceToday = false } = {}) {
    const { snapshotDate: date, id, totalInBase, baseCurrency } = snapshot;
    // Use exactly the same entry that load() selected, including same-day ties.
    const latest = state.history.at(-1);
    const replaced = replaceToday && latest?.date === date;
    const filename = replaced ? latest.filename : date + '_' + id + '.json';
    if (replaced) {
      if (!state.snapshot?.id || filename !== date + '_' + state.snapshot.id + '.json') {
        throw Error('快照 ID 与文件名不一致，无法覆盖');
      }
      snapshot = { ...snapshot, id: state.snapshot.id };
    }
    const entry = { date, totalInBase, baseCurrency, filename };
    const index = replaced
      ? state.index.map(e => e.filename === filename ? { ...e, ...entry } : e)
      : [...state.index, entry];
    const revision = await publish(state, [{
      path: 'snapshots/' + filename, mode: '100644', type: 'blob',
      content: JSON.stringify(snapshot, null, 2),
    }], index, (replaced ? 'refresh snapshot: ' : 'snapshot: ') + date);
    return { ...entry, revision, ...(replaceToday ? { replaced } : {}) };
  }

  async function trash(state, filename) {
    const path = 'snapshots/' + filename;
    const target = 'snapshots/trash/' + filename;
    const blob = state.blobs.get(path);
    if (!state.index.some(e => e.filename === filename) || blob?.type !== 'blob' ||
        blob.mode !== '100644' || !blob.sha || state.blobs.has(target)) {
      throw Error('快照文件异常或回收站已有同名文件');
    }
    // Reuse the exact blob pinned by load(), including any unknown fields.
    const index = state.index.filter(e => e.filename !== filename);
    const revision = await publish(state, [
      { path: target, mode: blob.mode, type: 'blob', sha: blob.sha },
      { path, mode: blob.mode, type: 'blob', sha: null },
    ], index, 'trash: ' + filename);
    return { revision, filename, remaining: index.length,
      latest: state.history.filter(e => e.filename !== filename).at(-1) ?? null };
  }
  return { load, save, trash };
}
