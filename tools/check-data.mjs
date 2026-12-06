#!/usr/bin/env node
/* ============================================================
 * 检查 data/questions.js 有没有明显问题（改完题目先跑一遍）
 * 用法：node tools/check-data.mjs
 * 只读不写，不会改动你的数据。
 * ============================================================ */
import fs from 'node:fs';

const FILE = 'data/questions.js';
const src = fs.readFileSync(FILE, 'utf8');
const at = src.lastIndexOf('window.QUIZ_DATA = ');
if (at < 0) {
  console.error('✗ 没找到 window.QUIZ_DATA = ...，文件可能被改坏了');
  process.exit(1);
}
let data;
try {
  data = JSON.parse(src.slice(at + 'window.QUIZ_DATA = '.length).trim().replace(/;$/, ''));
} catch (e) {
  console.error('✗ JSON 语法错误：', e.message);
  console.error('  常见原因：少了/多了逗号、用了中文引号“”，或最后一题后面多了逗号');
  process.exit(1);
}

const problems = [];
const ids = new Map();
const TYPES = { single: '单选题', judge: '判断题', essay: '简答资料题' };
const questions = Array.isArray(data.questions) ? data.questions : [];

questions.forEach((q, i) => {
  const tag = `第 ${i + 1} 项${q && q.id != null ? `（id=${q.id}）` : ''}`;
  if (!q || typeof q !== 'object') { problems.push(`${tag} 不是对象`); return; }
  if (q.id == null) problems.push(`${tag} 缺少 id`);
  else ids.set(q.id, (ids.get(q.id) || 0) + 1);

  if (!q.sec) problems.push(`${tag} 缺少 sec（章节）`);
  if (!q.q) problems.push(`${tag} 缺少 q（题干）`);

  const type = q.type;
  if (!TYPES[type]) problems.push(`${tag} type 只能是 single / judge / essay，当前是 ${JSON.stringify(type)}`);

  if (type === 'single') {
    if (!Array.isArray(q.opts) || q.opts.length < 2) problems.push(`${tag} 单选题至少要 2 个选项`);
    if (typeof q.ans !== 'string' || !/^[A-H]$/.test(q.ans.trim().toUpperCase()))
      problems.push(`${tag} 单选题 ans 应写成 "A" / "B" …，当前是 ${JSON.stringify(q.ans)}`);
    else if (Array.isArray(q.opts) && q.ans.trim().toUpperCase().charCodeAt(0) - 65 >= q.opts.length)
      problems.push(`${tag} ans=${q.ans} 超出了选项范围（共 ${q.opts.length} 个选项）`);
  }
  if (type === 'judge' && String(q.ans).trim() !== '对' && String(q.ans).trim() !== '错')
    problems.push(`${tag} 判断题 ans 应写成 "对" 或 "错"，当前是 ${JSON.stringify(q.ans)}`);
  if (type === 'essay' && (!Array.isArray(q.text) || !q.text.filter(Boolean).length)
      && (!Array.isArray(q.imgs) || !q.imgs.length))
    problems.push(`${tag} 简答题既没有 text 参考答案也没有 imgs 图片`);

  if (q.imgs != null && !Array.isArray(q.imgs)) problems.push(`${tag} imgs 应该是数组`);
});

ids.forEach((n, id) => { if (n > 1) problems.push(`id=${id} 重复出现 ${n} 次（页面会自动改号，但建议自己改）`); });

const chapters = [...new Set(questions.map(q => q.sec).filter(Boolean))];
const count = t => questions.filter(q => q.type === t).length;

console.log(`题数：${questions.length}    章节：${chapters.length}    单选题：${count('single')}    判断题：${count('judge')}    简答题：${count('essay')}`);
console.log('章节分布：');
chapters.forEach(c => console.log(`  · ${c}  ${questions.filter(q => q.sec === c).length} 题`));

if (problems.length) {
  console.log(`\n发现 ${problems.length} 个可能的问题：`);
  problems.forEach(p => console.log('  ! ' + p));
  process.exit(2);
}
console.log('\n✓ 没发现明显问题');
