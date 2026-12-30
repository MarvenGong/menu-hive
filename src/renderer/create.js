'use strict';
/* 「通过窗口创建文件」：选类型 + 填名字 → 落盘 → 在 Finder 中选中 */

const S = window.SRC;
const $ = (id) => document.getElementById(id);

let targetDir = new URLSearchParams(location.search).get('dir') || '';
let config = null;
let types = [];          // { label, ext, templatePath }
let selected = 0;
let userTouchedExt = false;

const FRIENDLY = {
  docx: 'Word', xlsx: 'Excel', pptx: 'PPT', txt: 'TXT', rtf: 'RTF', xml: 'XML',
  md: 'Markdown', pages: 'Pages', numbers: 'Numbers', keynote: 'Keynote',
  ai: 'Ai', psd: 'PSD', sketch: 'Sketch', fig: 'Figma', csv: 'CSV',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function setDir(p) {
  targetDir = p;
  $('dir-path').textContent = p;
  $('dir-path').title = p;
}

function renderTypes() {
  const box = $('types');
  box.innerHTML = '';
  if (!types.length) {
    box.innerHTML = '<div style="grid-column:1/-1;color:#98989d;font-size:12px;padding:16px">没有可用模板，请在主程序里添加</div>';
    return;
  }
  types.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'type' + (i === selected ? ' active' : '');
    b.innerHTML = `<span class="t-ext">.${esc(t.ext)}</span><span class="t-name">${esc(t.label)}</span>`;
    b.onclick = () => {
      selected = i;
      renderTypes();
      updateBadge(true);
    };
    box.appendChild(b);
  });
}

function currentType() { return types[selected] || types[0]; }

/** 输入框里若用户自己写了扩展名，尊重用户输入 */
function parseName() {
  const raw = $('name').value.trim();
  const t = currentType();
  const defExt = t ? t.ext : 'txt';
  if (!raw) return { name: '未命名', ext: defExt, custom: false };
  const m = raw.match(/^(.*)\.([A-Za-z0-9_+-]{1,12})$/);
  if (m && m[1]) return { name: m[1], ext: m[2].toLowerCase(), custom: m[2].toLowerCase() !== defExt };
  return { name: raw, ext: defExt, custom: false };
}

function updateBadge(fromTypeClick) {
  const p = parseName();
  $('ext-badge').textContent = '.' + p.ext;
  if (p.custom) {
    $('hint-ext').textContent = `已按扩展名 .${p.ext} 创建`;
  } else if (fromTypeClick) {
    $('hint-ext').textContent = '';
  }
}

function templateFor(ext) {
  const t = types.find((x) => x.ext === ext);
  return t && t.templatePath ? t.templatePath : null;
}

async function doCreate() {
  const btn = $('create');
  const p = parseName();
  $('status').textContent = '';
  if (!p.name) { $('status').textContent = '请输入文件名'; return; }
  if (/[\/:*?"<>|]/.test(p.name)) { $('status').textContent = '文件名不能包含 / \\ : * ? " < > |'; return; }

  btn.disabled = true;
  try {
    // 自定义扩展名时，若模板目录里正好有同名模板则使用之
    const res = await S.create({
      dir: targetDir,
      name: p.name,
      ext: p.ext,
      templatePath: templateFor(p.ext),
    });
    // 只在真实创建成功后关闭窗口（失败一律留在窗口里显示原因）
    $('status').textContent = '已创建：' + res.path;
    S.reveal(res.path);
    window.close();
  } catch (e) {
    $('status').textContent = '创建失败：' + (e && e.message ? e.message.replace(/^.*Error: /, '') : e);
    btn.disabled = false;
  }
}

$('create').onclick = doCreate;
$('cancel').onclick = () => window.close();
$('name').addEventListener('input', () => updateBadge(false));
$('name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); doCreate(); }
  if (e.key === 'Escape') window.close();
});
$('dir-btn').onclick = async () => {
  const p = await S.pickDir(targetDir);
  if (p) setDir(p);
};

S.onTargetDir((d) => { if (d) setDir(d); });

(async function init() {
  setDir(targetDir);
  config = await S.readConfig();
  const info = await S.listTemplates();

  // 类型 = 配置里启用的模板项，带上模板文件路径
  types = (config.templates || [])
    .filter((t) => t.enabled !== false)
    .map((t) => {
      let templatePath = null;
      if (t.templatePath) templatePath = t.templatePath;
      else if (t.builtin) {
        const f = info.user.find((u) => u.file === t.builtin) || info.builtin.find((u) => u.file === t.builtin);
        templatePath = f ? f.path : null;
      }
      return { label: t.label || FRIENDLY[t.ext] || t.ext.toUpperCase(), ext: (t.ext || '').toLowerCase(), templatePath };
    })
    .filter((t) => t.ext);

  // 记住上次选的类型
  const last = localStorage.getItem('lastType');
  if (last) {
    const i = types.findIndex((t) => t.ext === last);
    if (i >= 0) selected = i;
  }

  renderTypes();
  updateBadge(true);
  $('name').focus();
})();
