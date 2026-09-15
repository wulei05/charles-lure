const fs = require('fs');
const path = require('path');
const { parseStationList, filterStations } = require('../cloudfunctions/waterWatch/stations');

// 真实上游响应裁剪样本：四个分组里只有 qt 有数据，无缺字段、无重复站号
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/hangzhou-stations.json'), 'utf8'));

test('parseStationList 拍平分组并改字段名', () => {
  const list = parseStationList(FIXTURE);
  expect(list.length).toBe(30);
  const wen = list.find((s) => s.code === '70102100');
  expect(wen).toEqual({ code: '70102100', name: '闻家堰', type: 'TT', lat: 30.125649, lng: 120.167416 });
});

test('parseStationList 丢掉缺经纬度的站', () => {
  const list = parseStationList({ qt: [{ zh: '1', zm: '完整', wd: 30, jd: 120 }, { zh: '2', zm: '缺经度', wd: 30 }] });
  expect(list.map((s) => s.code)).toEqual(['1']);
});

test('parseStationList 丢掉缺站号或缺站名的站', () => {
  expect(parseStationList({ qt: [{ zh: '', zm: '无站号', wd: 30, jd: 120 }] })).toEqual([]);
  expect(parseStationList({ qt: [{ zh: '3', zm: '', wd: 30, jd: 120 }] })).toEqual([]);
});

test('parseStationList 同一站号出现在多个分组时只留一条', () => {
  const dup = [{ zh: '9', zm: '甲', wd: 30, jd: 120 }];
  expect(parseStationList({ qt: dup, cx: dup }).length).toBe(1);
});

test('parseStationList 对垃圾输入不抛异常', () => {
  expect(parseStationList(null)).toEqual([]);
  expect(parseStationList('x')).toEqual([]);
  expect(parseStationList({ qt: 'x' })).toEqual([]);
  expect(parseStationList({ qt: [null, 1, 'x'] })).toEqual([]);
});

test('filterStations 空关键词返回前 limit 条', () => {
  const list = parseStationList(FIXTURE);
  expect(filterStations(list, '', 5).length).toBe(5);
  expect(filterStations(list, null, 5).length).toBe(5);
  expect(filterStations(list, '   ', 5).length).toBe(5);
});

test('filterStations 默认上限 20 条', () => {
  expect(filterStations(parseStationList(FIXTURE), '').length).toBe(20);
});

test('filterStations 按站名子串匹配', () => {
  const list = parseStationList(FIXTURE);
  const hit = filterStations(list, '闻家堰');
  expect(hit.map((s) => s.code)).toContain('70102100');
  expect(hit.every((s) => s.name.indexOf('闻家堰') >= 0)).toBe(true);
});

test('filterStations 忽略站名非字符串的项', () => {
  expect(filterStations([{ code: '1', name: '甲' }, { code: '2' }, null, 'x'], '甲').length).toBe(1);
});

test('filterStations 匹配不到返回空数组', () => {
  expect(filterStations(parseStationList(FIXTURE), '不存在站名XYZ')).toEqual([]);
});

test('filterStations 非数组输入返回空数组', () => {
  expect(filterStations(null, '闻')).toEqual([]);
});
