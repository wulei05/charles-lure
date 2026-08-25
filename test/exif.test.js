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

// 手工构造一个含 GPS IFD 的最小 JPEG/EXIF 字节流（小端 TIFF）。
// lat/lng 各为 3 个 RATIONAL（度/分/秒）。返回 140 字节 ArrayBuffer。
function buildExifGps(latTriples, lngTriples) {
  const buf = new ArrayBuffer(140);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  dv.setUint16(0, 0xffd8);          // SOI
  dv.setUint16(2, 0xffe1);          // APP1
  dv.setUint16(4, 0x0000);          // length (未校验)
  u8[6] = 0x45; u8[7] = 0x78; u8[8] = 0x69; u8[9] = 0x66; // 'Exif'
  u8[10] = 0; u8[11] = 0;
  u8[12] = 0x49; u8[13] = 0x49;     // TIFF 'II' 小端
  dv.setUint16(14, 0x2a, true);
  dv.setUint32(16, 8, true);        // IFD0 偏移(相对 tiff=12) -> ifd0=20
  dv.setUint16(20, 1, true);        // IFD0 条目数
  dv.setUint16(22, 0x8825, true); dv.setUint16(24, 4, true); dv.setUint32(26, 1, true); dv.setUint32(30, 26, true); // GPS IFD 指针 -> gpsPtr=38
  dv.setUint32(34, 0, true);        // IFD0 next
  dv.setUint16(38, 4, true);        // GPS IFD 条目数
  dv.setUint16(40, 1, true); dv.setUint16(42, 2, true); dv.setUint32(44, 2, true); u8[48] = 0x4e; // GPSLatitudeRef 'N'
  dv.setUint16(52, 2, true); dv.setUint16(54, 5, true); dv.setUint32(56, 3, true); dv.setUint32(60, 80, true);  // GPSLatitude -> 92
  dv.setUint16(64, 3, true); dv.setUint16(66, 2, true); dv.setUint32(68, 2, true); u8[72] = 0x45; // GPSLongitudeRef 'E'
  dv.setUint16(76, 4, true); dv.setUint16(78, 5, true); dv.setUint32(80, 3, true); dv.setUint32(84, 104, true); // GPSLongitude -> 116
  dv.setUint32(88, 0, true);        // GPS IFD next
  let o = 92;
  for (const [num, den] of latTriples) { dv.setUint32(o, num, true); dv.setUint32(o + 4, den, true); o += 8; }
  o = 116;
  for (const [num, den] of lngTriples) { dv.setUint32(o, num, true); dv.setUint32(o + 4, den, true); o += 8; }
  return buf;
}

test('valid GPS EXIF parses to decimal degrees', () => {
  const buf = buildExifGps([[30, 1], [0, 1], [0, 1]], [[120, 1], [0, 1], [0, 1]]);
  expect(parseGps(buf)).toEqual({ lat: 30, lng: 120 });
});

test('zero-denominator RATIONAL returns null (finite guard), not NaN coords', () => {
  const buf = buildExifGps([[30, 0], [0, 1], [0, 1]], [[120, 1], [0, 1], [0, 1]]);
  expect(parseGps(buf)).toBeNull();
});
