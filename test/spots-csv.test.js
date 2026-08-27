const { parseSpotsCsv } = require('../miniprogram/utils/spots-csv');

test('parses name,lat,lng', () => {
  expect(parseSpotsCsv('之江大桥,30.19,120.15')).toEqual([{ name: '之江大桥', lat: 30.19, lng: 120.15 }]);
});
test('parses name,lng,lat (auto-detect order)', () => {
  expect(parseSpotsCsv('富春江,120.05,30.05')).toEqual([{ name: '富春江', lat: 30.05, lng: 120.05 }]);
});
test('skips header + blank + invalid lines', () => {
  const text = '名称,纬度,经度\n桐庐,29.81,119.68\n\n乱七八糟\n七堡,30.29,120.27';
  expect(parseSpotsCsv(text)).toEqual([
    { name: '桐庐', lat: 29.81, lng: 119.68 },
    { name: '七堡', lat: 30.29, lng: 120.27 },
  ]);
});
test('supports chinese comma and tabs', () => {
  expect(parseSpotsCsv('钓点A，30.1，120.2\n钓点B\t30.3\t120.4')).toEqual([
    { name: '钓点A', lat: 30.1, lng: 120.2 },
    { name: '钓点B', lat: 30.3, lng: 120.4 },
  ]);
});
test('empty / null safe', () => {
  expect(parseSpotsCsv('')).toEqual([]);
  expect(parseSpotsCsv(null)).toEqual([]);
});
