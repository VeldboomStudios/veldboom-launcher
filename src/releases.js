// Reading GitHub release data into what the launcher shows and installs.

const SPLIT = /\.zip\.\d{3}$/i;

function sha256Of(asset) {
  const m = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest || '');
  return m ? m[1].toLowerCase() : null;
}

function buildAssets(assets) {
  // Builds over GitHub's 2 GiB asset limit ship as byte-split volumes
  // (Game.zip.001, .002, ...) — concatenated in order they form one zip.
  const split = assets
    .filter((a) => SPLIT.test(a.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (split.length) return split;
  const single = assets.find((a) => a.name.toLowerCase().endsWith('.zip'));
  return single ? [single] : [];
}

function parseRelease(repo, rel) {
  const assets = buildAssets(rel.assets || []);
  if (!assets.length) return null;
  const parts = assets.map((a) => ({
    assetUrl: `https://api.github.com/repos/${repo}/releases/assets/${a.id}`,
    size: a.size || 0,
    sha256: sha256Of(a),
  }));
  return {
    version: String(rel.tag_name || '').replace(/^v/i, ''),
    parts,
    size: parts.reduce((s, p) => s + p.size, 0),
    notes: rel.body || '',
    published: rel.published_at || '',
  };
}

// Downloads of a game across all its releases. A split build is one download however
// many volumes it has, and one that stopped halfway is not a download: the volume
// fetched least often is the number of times the whole build arrived.
function countBuildDownloads(releases) {
  return releases.reduce((sum, rel) => {
    const assets = buildAssets(rel.assets || []);
    if (!assets.length) return sum;
    return sum + Math.min(...assets.map((a) => a.download_count || 0));
  }, 0);
}

// Downloads of a file set: every file counts, since each is fetched on its own.
function countFileDownloads(releases) {
  return releases.reduce(
    (sum, rel) => sum + (rel.assets || []).reduce((s, a) => s + (a.download_count || 0), 0),
    0
  );
}

module.exports = { countBuildDownloads, countFileDownloads, parseRelease, sha256Of };
