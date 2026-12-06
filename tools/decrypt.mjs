#!/usr/bin/env node
/* ============================================================
 * 解密任意一个「加密版」页面
 * ------------------------------------------------------------
 * 用法：
 *   node tools/decrypt.mjs <加密页.html> <输出.html> [密码]
 *
 * 例：
 *   node tools/decrypt.mjs _source/encrypted-index.html index.html "你的密码"
 *
 * 密码会先去掉空格、- 、_ 再统一转大写，所以带不带分隔符都行。
 * 原理：PBKDF2-SHA256(60 万次, salt) 派生 256 位密钥 → AES-256-GCM 解密正文。
 * ============================================================ */
import fs from 'node:fs';

const [, , inFile, outFile, pwdArg] = process.argv;
const PASSWORD = pwdArg || process.env.PASSWORD;

if (!inFile || !outFile) {
  console.error('用法: node tools/decrypt.mjs <加密页.html> <输出.html> [密码]');
  process.exit(1);
}
if (!PASSWORD) {
  console.error('缺少密码：请作为第 3 个参数传入，或设置环境变量 PASSWORD');
  process.exit(1);
}

const html = fs.readFileSync(inFile, 'utf8');
const m = html.match(/var META = (\{[\s\S]*?\});\s*(?:\r?\n|$)/);
if (!m) {
  console.error('没有在文件里找到 META（这不像加密版页面）');
  process.exit(1);
}
const META = JSON.parse(m[1]);

const normPwd = s => String(s || '').replace(/[\s\-_]/g, '').toUpperCase();
const b64 = s => new Uint8Array(Buffer.from(s, 'base64'));
const subtle = globalThis.crypto.subtle;

const base = await subtle.importKey('raw', new TextEncoder().encode(normPwd(PASSWORD)), { name: 'PBKDF2' }, false, ['deriveBits']);
const bits = await subtle.deriveBits(
  { name: 'PBKDF2', salt: b64(META.salt), iterations: META.iter, hash: 'SHA-256' }, base, 256);
const key = await subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, ['decrypt']);

const open = async (ivB64, ctB64, tagB64) => {
  const c = b64(ctB64), t = b64(tagB64);
  const buf = new Uint8Array(c.length + t.length);
  buf.set(c, 0); buf.set(t, c.length);
  return subtle.decrypt({ name: 'AES-GCM', iv: b64(ivB64), tagLength: 128 }, key, buf);
};

try {
  await open(META.check.iv, META.check.ct, META.check.tag);
} catch {
  console.error('密码不正确');
  process.exit(2);
}

const plain = await open(META.iv, META.ct, META.tag);
fs.writeFileSync(outFile, new TextDecoder().decode(plain));
console.log('已解密 →', outFile, '（' + plain.byteLength + ' 字节）');
