'use strict';
/**
 * 冒烟测试：不依赖 Electron 与 Finder，直接验证核心逻辑。
 * 运行：npm test
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const tpl = require('../src/main/templates');
const cfg = require('../src/main/config');
const icons = require('../src/main/icons');

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ✅ ' + name + (extra ? '  ' + extra : '')); }
  else { fail++; console.log('  ❌ ' + name + (extra ? '  ' + extra : '')); }
}

console.log('\n[1] 模板文件完整性');
for (const [file, magic] of [['docx.docx', 'PK'], ['xlsx.xlsx', 'PK'], ['pptx.pptx', 'PK']]) {
  const p = path.join(tpl.builtinDir(), file);
  const buf = fs.existsSync(p) ? fs.readFileSync(p) : Buffer.alloc(0);
  check(file + ' 存在且为 OOXML 容器', buf.length > 500 && buf.slice(0, 2).toString() === magic, buf.length + ' bytes');
}

console.log('\n[2] 文件创建');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-smoke-'));
const r1 = tpl.createFile({ dir, name: '未命名', ext: 'docx', templatePath: path.join(tpl.builtinDir(), 'docx.docx') });
check('创建 docx', fs.existsSync(r1.path), path.basename(r1.path));
const r2 = tpl.createFile({ dir, name: '未命名', ext: 'docx', templatePath: path.join(tpl.builtinDir(), 'docx.docx') });
check('重名自动编号', path.basename(r2.path) === '未命名 2.docx', path.basename(r2.path));
const r3 = tpl.createFile({ dir, name: 'readme', ext: 'md' });
check('创建空 md', fs.statSync(r3.path).size === 0);
const r4 = tpl.createFile({ dir, name: 'my notes', ext: 'txt' });
check('含空格文件名', path.basename(r4.path) === 'my notes.txt');

let threw = false;
try { tpl.createFile({ dir: path.join(dir, 'nope'), name: 'a', ext: 'txt' }); } catch { threw = true; }
check('目标目录不存在时抛错', threw);

console.log('\n[3] 配置读写');
const c = cfg.readConfig();
check('配置可读取', c && Array.isArray(c.templates), c.templates.length + ' 个模板');
check('配置含编辑器', Array.isArray(c.editors) && c.editors.length > 0, c.editors.length + ' 个');

console.log('\n[4] 应用图标提取');
const vs = '/Applications/Visual Studio Code.app';
if (fs.existsSync(vs)) {
  const d = icons.appIconDataUrl(vs);
  check('VS Code 图标提取', !!d && d.startsWith('data:image/png'), d ? d.length + ' chars' : 'null');
} else {
  console.log('  ⏭  未安装 VS Code，跳过');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('\n' + (fail === 0 ? `全部通过 (${pass})` : `通过 ${pass}，失败 ${fail}`));
process.exit(fail ? 1 : 0);
