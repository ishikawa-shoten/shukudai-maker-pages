// 写真から紙を見つけてまっすぐに直す処理と、A4のPDFを作る処理(画面に依存しない部分)
(function (root) {
  'use strict';

  var A4_RATIO = Math.SQRT2;            // A4・B5 の たて÷よこ
  var A4_PT = [595.28, 841.89];         // A4 の大きさ(PDFの単位)

  // 明るさの配列から、白い部分と背景を分けるしきい値を決める(大津の方法)
  function otsu(gray) {
    var hist = new Array(256).fill(0), i, n = gray.length;
    for (i = 0; i < n; i++) hist[gray[i]]++;
    var sum = 0;
    for (i = 0; i < 256; i++) sum += i * hist[i];
    var sumB = 0, wB = 0, best = 0, th = 127;
    for (i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      var wF = n - wB;
      if (!wF) break;
      sumB += i * hist[i];
      var mB = sumB / wB, mF = (sum - sumB) / wF;
      var v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; th = i; }
    }
    return th;
  }

  function quadArea(q) {
    var a = 0;
    for (var i = 0; i < 4; i++) { var p = q[i], n = q[(i + 1) % 4]; a += p[0] * n[1] - n[0] * p[1]; }
    return Math.abs(a) / 2;
  }

  // 紙(いちばん大きい明るいかたまり)の四すみを見つける。gray は縮小した明るさの配列。
  // 返り値: [左上, 右上, 右下, 左下](gray の座標)。見つからなければ null
  function detect(gray, w, h) {
    var n = w * h, th = otsu(gray), i;
    var label = new Int32Array(n);            // 0: 未調査 / -1: 暗い / 1以上: かたまりの番号
    for (i = 0; i < n; i++) if (gray[i] <= th) label[i] = -1;
    var stack = new Int32Array(n), bestId = 0, bestSize = 0, id = 0;
    for (var s = 0; s < n; s++) {
      if (label[s] !== 0) continue;
      id++;
      var top = 0, size = 0;
      stack[top++] = s; label[s] = id;
      while (top) {
        var p = stack[--top], x = p % w;
        size++;
        if (x > 0 && label[p - 1] === 0) { label[p - 1] = id; stack[top++] = p - 1; }
        if (x < w - 1 && label[p + 1] === 0) { label[p + 1] = id; stack[top++] = p + 1; }
        if (p >= w && label[p - w] === 0) { label[p - w] = id; stack[top++] = p - w; }
        if (p < n - w && label[p + w] === 0) { label[p + w] = id; stack[top++] = p + w; }
      }
      if (size > bestSize) { bestSize = size; bestId = id; }
    }
    if (bestSize < n * 0.2) return null;      // 紙が小さすぎる・見つからない
    // 四すみ: 左上は x+y が最小、右下は最大、右上は x-y が最大、左下は最小
    var tl = null, tr = null, br = null, bl = null, vtl = Infinity, vbr = -Infinity, vtr = -Infinity, vbl = Infinity;
    for (i = 0; i < n; i++) {
      if (label[i] !== bestId) continue;
      var px = i % w, py = (i - px) / w, a = px + py, d = px - py;
      if (a < vtl) { vtl = a; tl = [px, py]; }
      if (a > vbr) { vbr = a; br = [px, py]; }
      if (d > vtr) { vtr = d; tr = [px, py]; }
      if (d < vbl) { vbl = d; bl = [px, py]; }
    }
    var q = [tl, tr, br, bl], area = quadArea(q);
    // 四角形らしくない(かたまりと四角の面積が合わない)ときは使わない
    if (area < n * 0.2 || bestSize / area < 0.8 || bestSize / area > 1.15) return null;
    // 画面いっぱいに紙が写っているときは、切り取る意味がないので使わない
    if (area > n * 0.97) return null;
    return q;
  }

  // 四角形のたて・よこの長さ(向かい合う辺の平均)
  function quadSize(q) {
    function d(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
    return [(d(q[0], q[1]) + d(q[3], q[2])) / 2, (d(q[0], q[3]) + d(q[1], q[2])) / 2];
  }

  // 仕上がりの大きさを決める。たて・よこの比がA4に近ければ、A4ぴったりにそろえる
  function outputSize(q, longSide) {
    var s = quadSize(q), w = s[0], h = s[1];
    var portrait = h >= w, r = portrait ? h / w : w / h;
    var isA4 = Math.abs(r - A4_RATIO) / A4_RATIO < 0.12;
    if (isA4) r = A4_RATIO;
    var short = Math.round(longSide / r);
    return { w: portrait ? short : longSide, h: portrait ? longSide : short, a4: isA4 };
  }

  // 四角形 q の中身を、ow×oh の長方形に引きのばして写す(台形のゆがみを直す)
  function warp(src, sw, sh, q, ow, oh) {
    var x0 = q[0][0], y0 = q[0][1], x1 = q[1][0], y1 = q[1][1], x2 = q[2][0], y2 = q[2][1], x3 = q[3][0], y3 = q[3][1];
    var dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
    var dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
    var den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    var g = (sx * dy2 - dx2 * sy) / den, hh = (dx1 * sy - sx * dy1) / den;
    var a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, c = x0;
    var d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3, f = y0;
    var out = new Uint8ClampedArray(ow * oh * 4);
    for (var oy = 0; oy < oh; oy++) {
      var v = (oy + 0.5) / oh;
      for (var ox = 0; ox < ow; ox++) {
        var u = (ox + 0.5) / ow, k = g * u + hh * v + 1;
        var fx = (a * u + b * v + c) / k - 0.5, fy = (d * u + e * v + f) / k - 0.5;
        if (fx < 0) fx = 0; else if (fx > sw - 1.001) fx = sw - 1.001;
        if (fy < 0) fy = 0; else if (fy > sh - 1.001) fy = sh - 1.001;
        var ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy;
        var p = (iy * sw + ix) * 4, pr = p + 4, pd = p + sw * 4, pdr = pd + 4, o = (oy * ow + ox) * 4;
        var w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        out[o] = src[p] * w00 + src[pr] * w10 + src[pd] * w01 + src[pdr] * w11;
        out[o + 1] = src[p + 1] * w00 + src[pr + 1] * w10 + src[pd + 1] * w01 + src[pdr + 1] * w11;
        out[o + 2] = src[p + 2] * w00 + src[pr + 2] * w10 + src[pd + 2] * w01 + src[pdr + 2] * w11;
        out[o + 3] = 255;
      }
    }
    return out;
  }

  // JPEG画像1枚を、A4 1ページのPDFにする(画像は紙いっぱいに、はみ出さないように置く)
  function pdf(jpeg, iw, ih) {
    var landscape = iw > ih;
    var pw = landscape ? A4_PT[1] : A4_PT[0], ph = landscape ? A4_PT[0] : A4_PT[1];
    var s = Math.min(pw / iw, ph / ih), dw = iw * s, dh = ih * s;
    var content = 'q ' + dw.toFixed(2) + ' 0 0 ' + dh.toFixed(2) + ' ' + ((pw - dw) / 2).toFixed(2) + ' ' + ((ph - dh) / 2).toFixed(2) + ' cm /Im0 Do Q';
    var parts = [], offsets = [], pos = 0;
    function push(x) {
      var bytes = typeof x === 'string' ? Uint8Array.from(x, function (ch) { return ch.charCodeAt(0); }) : x;
      parts.push(bytes); pos += bytes.length;
    }
    function obj(n, body) { offsets[n] = pos; push(n + ' 0 obj\n' + body + '\nendobj\n'); }
    push('%PDF-1.4\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4] = pos;
    push('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + iw + ' /Height ' + ih +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
    push(jpeg);
    push('\nendstream\nendobj\n');
    obj(5, '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
    var xref = pos, table = 'xref\n0 6\n0000000000 65535 f \n';
    for (var i = 1; i <= 5; i++) table += ('0000000000' + offsets[i]).slice(-10) + ' 00000 n \n';
    push(table + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(pos), at = 0;
    parts.forEach(function (p) { out.set(p, at); at += p.length; });
    return out;
  }

  var api = { detect: detect, outputSize: outputSize, warp: warp, pdf: pdf, quadArea: quadArea };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Scan = api;
})(this);
