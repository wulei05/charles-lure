// 极简 EXIF GPS 解析：仅读 GPSLatitude/GPSLongitude。任何异常/缺失都返回 null。
function parseGps(buffer) {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 4) return null;
    if (view.getUint16(0) !== 0xffd8) return null; // 非 JPEG
    let offset = 2;
    while (offset < view.byteLength) {
      if (view.getUint16(offset) !== 0xffe1) { // 只找 APP1(EXIF)
        if (view.getUint16(offset) === 0xffd9) return null; // EOI
        offset += 2 + view.getUint16(offset + 2);
        continue;
      }
      const app1 = offset + 4;
      if (view.getUint32(app1) !== 0x45786966) return null; // 'Exif'
      const tiff = app1 + 6;
      const little = view.getUint16(tiff) === 0x4949;
      const g = (o) => view.getUint16(o, little);
      const g4 = (o) => view.getUint32(o, little);
      const ifd0 = tiff + g4(tiff + 4);
      const n = g(ifd0);
      let gpsPtr = 0;
      for (let i = 0; i < n; i++) {
        const e = ifd0 + 2 + i * 12;
        if (g(e) === 0x8825) gpsPtr = tiff + g4(e + 8);
      }
      if (!gpsPtr) return null;
      const gn = g(gpsPtr);
      let latRef = 'N', lngRef = 'E', lat = null, lng = null;
      const rat = (o) => g4(o) / g4(o + 4);
      const dms = (o) => rat(o) + rat(o + 8) / 60 + rat(o + 16) / 3600;
      for (let i = 0; i < gn; i++) {
        const e = gpsPtr + 2 + i * 12;
        const tag = g(e);
        const valOff = tiff + g4(e + 8);
        if (tag === 1) latRef = String.fromCharCode(view.getUint8(e + 8));
        if (tag === 2) lat = dms(valOff);
        if (tag === 3) lngRef = String.fromCharCode(view.getUint8(e + 8));
        if (tag === 4) lng = dms(valOff);
      }
      if (lat == null || lng == null) return null;
      if (!isFinite(lat) || !isFinite(lng)) return null; // 防止零分母 RATIONAL 产生 NaN/Infinity
      return { lat: latRef === 'S' ? -lat : lat, lng: lngRef === 'W' ? -lng : lng };
    }
    return null;
  } catch (e) {
    return null;
  }
}
module.exports = { parseGps };
