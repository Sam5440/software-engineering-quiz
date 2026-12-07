#!/usr/bin/env node
/* ============================================================
 * 把本地改好的 index.html / knowledge.html 重新打包成
 * 「加密版」（带密码锁屏页，和原网站一模一样的形式）
 * ------------------------------------------------------------
 * 用法：
 *   node tools/build-encrypted.mjs <密码>
 *   PASSWORD=<密码> node tools/build-encrypted.mjs
 *
 * 密码必须自己传入，脚本里不保存任何密码，避免明文进入版本库。
 *
 * 输出到 dist/index.html 和 dist/knowledge.html：
 *   - 两个页面共用一个 salt 和同一个内容密钥，
 *     所以「专属密码 / ?p= 一键链接」在两页之间通用（与原站一致）
 *   - 直接把 dist 里的两个文件上传到静态托管即可
 *
 * 锁屏页面本身来自 _source/ 里的原始加密页（只替换了 META 加密块），
 * 因此设备码、专属密码、一键链接、记住本设备等功能全部保留。
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';

const ITER = 600000;
const PASSWORD = process.argv[2] || process.env.PASSWORD;

if (!PASSWORD) {
  console.error('缺少密码：请作为第一个参数传入，或设置环境变量 PASSWORD');
  console.error('例：node tools/build-encrypted.mjs "你的密码"');
  process.exit(1);
}

const normPwd = s => String(s || '').replace(/[\s\-_]/g, '').toUpperCase();
const b64 = buf => Buffer.from(buf).toString('base64');
const subtle = globalThis.crypto.subtle;

const TARGETS = [
  {
    src: 'index.html', template: '_source/encrypted-index.html', out: 'dist/index.html', name: '题库练习',
    /* 本地为了好改，题目放在 data/questions.js；打包时把内容内联回页面，保持单文件自包含 */
    inline: [{ tag: '<script src="data/questions.js"></script>', file: 'data/questions.js' }],
  },
  { src: 'knowledge.html', template: '_source/encrypted-knowledge.html', out: 'dist/knowledge.html', name: '知识点汇总' },
];

for (const t of TARGETS) {
  if (!fs.existsSync(t.src)) { console.error('缺少源文件:', t.src); process.exit(1); }
  if (!fs.existsSync(t.template)) { console.error('缺少锁屏模板:', t.template); process.exit(1); }
}

/* 一次构建 = 一个新的随机 salt（两个页面共用） */
const saltBytes = crypto.getRandomValues(new Uint8Array(16));
const base = await subtle.importKey('raw', new TextEncoder().encode(normPwd(PASSWORD)), { name: 'PBKDF2' }, false, ['deriveBits']);
const bits = await subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: ITER, hash: 'SHA-256' }, base, 256);
const key = await subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, ['encrypt']);

async function seal(text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = new Uint8Array(await subtle.encrypt(
    { name: 'AES-GCM', iv, tagLength: 128 }, key, new TextEncoder().encode(text)));
  return {
    iv: b64(iv),
    ct: b64(out.slice(0, out.length - 16)),
    tag: b64(out.slice(out.length - 16)),
  };
}

fs.mkdirSync('dist', { recursive: true });

/* 校验块：随便一段短文本，用于「密码对不对」 */
const check = await seal('check:v1');

for (const t of TARGETS) {
  let page = fs.readFileSync(t.src, 'utf8');
  for (const item of t.inline || []) {
    if (!page.includes(item.tag)) { console.error('源文件里找不到内联点:', item.tag, '（', t.src, '）'); process.exit(1); }
    const code = fs.readFileSync(item.file, 'utf8');
    page = page.replace(item.tag, '<script>\n' + code + '\n</script>');
  }
  const body = await seal(page);
  const META = {
    salt: b64(saltBytes),
    iv: body.iv,
    ct: body.ct,
    tag: body.tag,
    iter: ITER,
    check: { iv: check.iv, ct: check.ct, tag: check.tag },
  };

  let tpl = fs.readFileSync(t.template, 'utf8');
  const re = /^var META = .*;$/m;
  if (!re.test(tpl)) { console.error('模板里没找到 META:', t.template); process.exit(1); }
  tpl = tpl.replace(re, 'var META = ' + JSON.stringify(META) + ';');
  /* 原托管平台注入的运行时脚本，换地方部署会 404，打包时去掉 */
  tpl = tpl.replace(/\s*<script src="\/\.__zcode\/[^"]*"[^>]*><\/script>/g, '');

  fs.mkdirSync(path.dirname(t.out), { recursive: true });
  fs.writeFileSync(t.out, tpl);
  console.log('已生成', t.out, '(' + (fs.statSync(t.out).size / 1024 / 1024).toFixed(2) + ' MB) ←', t.src);
}

console.log('\n完成 √  已按指定密码加密');
console.log('上传 dist/ 里的文件即可（保持两页同级目录，链接才通）。');
