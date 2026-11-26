'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../public/js/cleaner.js');

test('3.1 ลบ Spacebar ซ้ำระหว่างคำ', () => {
  const r = analyze('การศึกษา    และพัฒนา  เว็บ');
  assert.equal(r.text, 'การศึกษา และพัฒนา เว็บ');
  assert.equal(r.stats.double, 2);
});

test('3.2 Spacebar ต้นบรรทัด → Tab', () => {
  const r = analyze('     1. บทนำ');
  assert.equal(r.text, '\t1. บทนำ');
  assert.equal(r.stats.leading, 1);
});

test('3.2 เว้นวรรคต้นบรรทัดเพียง 1 เคาะ → ลบทิ้ง', () => {
  assert.equal(analyze(' ข้อความ').text, 'ข้อความ');
});

test('3.2 Tab เดิมไม่ถูกนับว่าผิด', () => {
  const r = analyze('\tย่อหน้าถูกต้อง');
  assert.equal(r.text, '\tย่อหน้าถูกต้อง');
  assert.equal(r.stats.total, 0);
});

test('3.3 ลบเว้นวรรคท้ายบรรทัด', () => {
  const r = analyze('ข้อความ   \nบรรทัดสอง\t ');
  assert.equal(r.text, 'ข้อความ\nบรรทัดสอง');
  assert.equal(r.stats.trailing, 2);
});

test('บรรทัดที่มีแต่ช่องว่างกลายเป็นบรรทัดว่าง', () => {
  const r = analyze('ก\n     \nข');
  assert.equal(r.text, 'ก\n\nข');
  assert.equal(r.stats.trailing, 1);
});

test('ไม่แตะสูตร LaTeX และตำแหน่งรูปภาพ', () => {
  const r = analyze('สูตร  $a  +  b$  และ  [[IMG:img1]]');
  assert.equal(r.text, 'สูตร $a  +  b$ และ [[IMG:img1]]');
  const d = analyze('$$\\frac{a}{b}  +  c$$');
  assert.equal(d.text, '$$\\frac{a}{b}  +  c$$');
});

test('แก้คำไทยที่พิมพ์ผิดบ่อย', () => {
  assert.equal(analyze('เเม่').text, 'แม่');
  assert.equal(analyze('นํา').text, 'นำ');
  assert.equal(analyze('ก ่อน').text, 'ก่อน');
  assert.equal(analyze('ก่่อน').text, 'ก่อน');
  assert.equal(analyze('ก\u0E48\u0E35').text, 'ก\u0E35\u0E48'); // ก่ี → กี่
});

test('ปิดตัวเลือกแล้วต้องไม่แก้', () => {
  const src = '   ก  ข   ';
  const r = analyze(src, { double: false, leading: false, trailing: false, thai: false });
  assert.equal(r.text, src);
  assert.equal(r.stats.total, 0);
});

test('ตำแหน่งไฮไลต์ (issues) ถูกต้องและเรียงลำดับ', () => {
  const r = analyze('  ab  c ');
  assert.deepEqual(
    r.issues.map((i) => [i.start, i.end, i.type]),
    [[0, 2, 'leading'], [4, 6, 'double'], [7, 8, 'trailing']]
  );
});

test('แปลง CRLF และ NBSP', () => {
  const r = analyze('ก\u00A0\u00A0ข\r\nค');
  assert.equal(r.text, 'ก ข\nค');
});

test('ผลลัพธ์ทำซ้ำได้ (idempotent)', () => {
  const once = analyze('     หัวข้อ   \n  ก  ข เเละ ก ่อน  ').text;
  assert.equal(analyze(once).text, once);
});

test('แบบฟอร์มไทย: ปกป้องช่องติ๊กถูก (     ), คงระดับย่อหน้า/เส้นลงชื่อขวา และคอลัมน์ 2 ฝั่ง', () => {
  const form = [
    '   (     )  ควรอนุมัติ',
    '                   ❑  ประเภทย่อย',
    '                                                   ลงชื่อ...............',
    'หัวหน้าแผนกวิชา                              รองผู้อำนวยการ',
  ].join('\n');
  const r = analyze(form);
  const lines = r.text.split('\n');
  assert.equal(lines[0], '\t(     ) ควรอนุมัติ', 'ช่องวงเล็บติ๊กถูก (     ) ต้องไม่ถูกยุบเป็น ( )');
  assert.ok(lines[1].startsWith('\t\t❑'), 'ย่อหน้าลึก 19 เคาะต้องได้มากกว่า 1 Tab');
  assert.ok(lines[2].startsWith('\t\t\t\t\t\tลงชื่อ'), 'เส้นลงชื่อฝั่งขวาต้องคงระดับ Tab ฝั่งขวา');
  assert.ok(lines[3].includes('หัวหน้าแผนกวิชา\t') && lines[3].endsWith('รองผู้อำนวยการ'), 'คอลัมน์ 2 ฝั่งต้องคั่นด้วย Tab ไม่ชนติดกัน');
});
