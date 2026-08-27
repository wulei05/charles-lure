// 解析粘贴的 CSV/坐标文本 → [{name, lat, lng}]
// 支持 “名称,纬度,经度” 或 “名称,经度,纬度”（按中国经纬度范围自动判断）。
// 分隔符：逗号/中文逗号/制表符。跳过表头与非法行，绝不抛错。
function inLat(v) { return v >= 3 && v <= 54; }
function inLng(v) { return v >= 73 && v <= 136; }

function parseSpotsCsv(text) {
  const out = [];
  const lines = String(text == null ? '' : text).split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/[,\t，]/).map((s) => s.trim());
    if (parts.length < 3) continue;
    const name = parts[0];
    const a = parseFloat(parts[1]);
    const b = parseFloat(parts[2]);
    if (!name || isNaN(a) || isNaN(b)) continue;
    let lat, lng;
    if (inLat(a) && inLng(b)) { lat = a; lng = b; }
    else if (inLng(a) && inLat(b)) { lat = b; lng = a; }
    else continue;
    out.push({ name, lat, lng });
  }
  return out;
}

module.exports = { parseSpotsCsv };
