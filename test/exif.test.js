const { parseGps } = require('../miniprogram/utils/exif');

test('non-jpeg returns null', () => {
  expect(parseGps(new Uint8Array([1, 2, 3]).buffer)).toBeNull();
});
test('empty returns null', () => {
  expect(parseGps(new ArrayBuffer(0))).toBeNull();
});
test('jpeg without exif returns null', () => {
  // 最小 JPEG SOI + EOI，无 EXIF
  expect(parseGps(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer)).toBeNull();
});
