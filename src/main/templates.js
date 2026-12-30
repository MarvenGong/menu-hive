'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { TEMPLATE_DIR } = require('./config');

/** 随程序分发的内置模板目录（打包后在 Resources/templates） */
function builtinDir() {
  return path.join(__dirname, '..', '..', 'resources', 'templates');
}

function listBuiltin() {
  const dir = builtinDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((f) => ({
    file: f,
    ext: path.extname(f).slice(1),
    path: path.join(dir, f),
  }));
}

/** 内置模板拷到用户目录，之后可自行替换/新增（模板目录即用户资产） */
function syncBuiltinTemplates() {
  const dst = TEMPLATE_DIR;
  fs.mkdirSync(dst, { recursive: true });
  const copied = [];
  for (const t of listBuiltin()) {
    const target = path.join(dst, t.file);
    if (!fs.existsSync(target)) {
      try { fs.copyFileSync(t.path, target); copied.push(t.file); } catch {}
    }
  }
  return copied;
}

/** 用户模板目录里的全部文件（覆盖内置 + 自己丢进来的） */
function listUserTemplates() {
  if (!fs.existsSync(TEMPLATE_DIR)) return [];
  return fs.readdirSync(TEMPLATE_DIR)
    .filter((f) => !f.startsWith('.'))
    .map((f) => {
      const p = path.join(TEMPLATE_DIR, f);
      let size = 0;
      try { size = fs.statSync(p).size; } catch {}
      return { file: f, ext: path.extname(f).slice(1).toLowerCase(), path: p, size };
    });
}

/** 生成不重名的目标路径：未命名.txt / 未命名 2.txt … */
function uniqueTarget(dir, name, ext) {
  const fsx = fs;
  const base = name && name.trim() ? name.trim() : '未命名';
  const cleanExt = ext.startsWith('.') ? ext : '.' + ext;
  let candidate = base + cleanExt;
  let n = 1;
  while (fsx.existsSync(path.join(dir, candidate))) {
    n += 1;
    candidate = `${base} ${n}${cleanExt}`;
  }
  return path.join(dir, candidate);
}

/** 真正落盘：有模板则拷贝，否则写空文件 */
function createFile({ dir, name, ext, templatePath }) {
  if (!fs.existsSync(dir)) throw new Error('目标目录不存在：' + dir);
  const target = uniqueTarget(dir, name, ext);
  if (templatePath && fs.existsSync(templatePath)) {
    fs.copyFileSync(templatePath, target);
  } else {
    fs.writeFileSync(target, '');
  }
  if (!fs.existsSync(target)) throw new Error('文件创建后校验失败：' + target);
  return { path: target, size: fs.statSync(target).size };
}

module.exports = { listBuiltin, syncBuiltinTemplates, listUserTemplates, createFile, uniqueTarget, builtinDir };
