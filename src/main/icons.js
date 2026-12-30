'use strict';
/**
 * 从 .app 提取真实图标。
 * macOS 的 .icns 内部按尺寸分包，多数现代应用直接内嵌 PNG 数据，
 * 因此可以解析容器取出 PNG，无需依赖系统图像 API。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 解析 icns 容器，返回最大可用 PNG 的 Buffer（无则 null） */
function extractLargestPngFromIcns(icnsPath) {
  let buf;
  try { buf = fs.readFileSync(icnsPath); } catch { return null; }
  if (buf.length < 8 || buf.toString('ascii', 0, 4) !== 'icns') return null;

  const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const entries = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const type = buf.toString('ascii', off, off + 4);
    const len = buf.readUInt32BE(off + 4);
    if (len < 8 || off + len > buf.length) break;
    const data = buf.subarray(off + 8, off + len);
    if (data.length > 8 && data.subarray(0, 4).equals(PNG_MAGIC)) {
      entries.push({ type, size: data.length, data });
    }
    off += len;
  }
  if (!entries.length) return null;
  entries.sort((a, b) => b.size - a.size);
  return entries[0].data;
}

/** 读取 .app 的图标，返回 data URL；失败返回 null */
function appIconDataUrl(appPath) {
  try {
    const plist = path.join(appPath, 'Contents', 'Info.plist');
    const res = path.join(appPath, 'Contents', 'Resources');
    const { execFileSync } = require('node:child_process');

    let iconName = null;
    try {
      const raw = execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist], { encoding: 'utf8' });
      iconName = JSON.parse(raw).CFBundleIconFile || null;
    } catch {}

    const cands = [];
    if (iconName) {
      cands.push(path.join(res, iconName.endsWith('.icns') ? iconName : iconName + '.icns'));
      cands.push(path.join(res, iconName));
    }
    try {
      for (const f of fs.readdirSync(res)) {
        if (f.endsWith('.icns')) {
          const p = path.join(res, f);
          if (!cands.includes(p)) cands.push(p);
        }
      }
    } catch {}

    for (const c of cands) {
      if (!fs.existsSync(c)) continue;
      const png = extractLargestPngFromIcns(c);
      if (png) return 'data:image/png;base64,' + png.toString('base64');
    }
    return null;
  } catch {
    return null;
  }
}

module.exports = { extractLargestPngFromIcns, appIconDataUrl };
