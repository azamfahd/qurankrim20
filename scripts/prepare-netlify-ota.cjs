const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FORCE = process.argv.includes('--force');
const IS_NETLIFY = process.env.NETLIFY === 'true';

const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const VERSION_PATH = fs.existsSync(path.join(DIST_DIR, 'version.json'))
  ? path.join(DIST_DIR, 'version.json')
  : path.join(ROOT_DIR, 'public', 'version.json');

const GITHUB_OTA_URL =
  process.env.OTA_SOURCE_URL ||
  'https://github.com/azamfahd/qurankrim20/releases/download/latest/ota-bundle.zip';

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex').toLowerCase();
}

function isValidZipHeader(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size < 100 * 1024) return false;
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, 0);
    fs.closeSync(fd);
    return buf[0] === 0x50 && buf[1] === 0x4b;
  } catch {
    return false;
  }
}

async function downloadToFile(url, destPath) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'AnisAlQulub-Netlify-OTA-Sync/1.0',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    fs.writeFileSync(destPath, Buffer.from(arrayBuffer));
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  if (!IS_NETLIFY && !FORCE) {
    console.log('[prepare-netlify-ota] Skipping remote OTA bundle mirror outside Netlify build.');
    return;
  }

  if (!fs.existsSync(DIST_DIR)) {
    console.log('[prepare-netlify-ota] dist/ directory not found; skipping.');
    return;
  }

  let expectedSha256 = '';
  try {
    if (fs.existsSync(VERSION_PATH)) {
      const versionJson = JSON.parse(fs.readFileSync(VERSION_PATH, 'utf8'));
      if (typeof versionJson.otaSha256 === 'string') {
        expectedSha256 = versionJson.otaSha256.trim().toLowerCase();
      }
    }
  } catch (err) {
    console.warn('[prepare-netlify-ota] Failed to parse version.json:', err.message);
  }

  const destZip = path.join(DIST_DIR, 'ota-bundle.zip');
  const tmpZip = path.join(DIST_DIR, 'ota-bundle.zip.tmp');

  // If GitHub Actions hasn't published a matching ota-bundle.zip yet for this commit,
  // avoid serving a stale/mismatched zip; netlify.toml non-forced redirect handles fallback.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await downloadToFile(GITHUB_OTA_URL, tmpZip);
      if (!isValidZipHeader(tmpZip)) {
        throw new Error('Downloaded file is not a valid OTA zip archive');
      }

      const actualSha256 = sha256File(tmpZip);
      if (/^[0-9a-f]{64}$/.test(expectedSha256) && actualSha256 !== expectedSha256) {
        console.warn(
          `[prepare-netlify-ota] SHA-256 mismatch (expected ${expectedSha256.slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...). Skipping dist/ota-bundle.zip so fallback redirect stays active until release metadata commits.`
        );
        if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
        if (fs.existsSync(destZip)) fs.unlinkSync(destZip);
        return;
      }

      if (fs.existsSync(destZip)) fs.unlinkSync(destZip);
      fs.renameSync(tmpZip, destZip);
      const mb = (fs.statSync(destZip).size / (1024 * 1024)).toFixed(2);
      console.log(`✅ [prepare-netlify-ota] Staged verified dist/ota-bundle.zip (${mb} MB, sha256=${actualSha256.slice(0, 12)}...)`);
      return;
    } catch (err) {
      if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
      console.warn(`[prepare-netlify-ota] Attempt ${attempt} failed: ${err.message}`);
    }
  }
}

main().catch((err) => {
  console.warn('[prepare-netlify-ota] Non-fatal notice:', err?.message || err);
});
