// 宿題メーカー: 画面の動き
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ---------- タブ ----------
  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t === b); });
      document.querySelectorAll('.panel').forEach(function (p) { p.classList.toggle('active', p.id === 'panel-' + b.dataset.tab); });
    });
  });

  // =====================================================
  // ① 写真から作る
  // =====================================================
  var MAX_SIDE = 2200;                      // 長辺の上限(A4印刷に十分で、処理も軽い)
  var FONTS = {
    kyokasho: '"UD デジタル 教科書体 N-R","UD Digi Kyokasho N-R","UD デジタル 教科書体 NK-R","UD Digi Kyokasho NK-R","HG教科書体","Hiragino Maru Gothic ProN","Yu Gothic",sans-serif',
    gothic: '"Yu Gothic","Meiryo",sans-serif',
    mincho: '"Yu Mincho","MS Mincho",serif'
  };
  var view = $('view'), vctx = view.getContext('2d');
  var src = document.createElement('canvas');    // 元の写真(縮小済み)
  var proc = document.createElement('canvas');   // 書き込みを消したあと
  var srcData = null, bg = null;                 // 元の画素 / 紙の明るさ(かげ)の見積もり
  var ops = [];                                  // 手直しの履歴
  var drawing = null;                            // いま描いている途中の操作
  var printDirty = true;                         // 印刷用の画像を作りなおす必要があるか

  function setEnabled(on) {
    ['rotateBtn', 'saveBtn', 'printPhotoBtn', 'resetBtn', 'fitBtn', 'aiAgainBtn', 'aiNewBtn', 'detailBtn', 'cornerBtn'].forEach(function (id) { $(id).disabled = !on; });
    $('undoBtn').disabled = !on || ops.length === 0;
  }

  function onFile(e) {
    var f = e.target.files[0];
    if (!f) return;
    var img = new Image();
    img.onload = function () {
      var s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      src.width = Math.round(img.naturalWidth * s);
      src.height = Math.round(img.naturalHeight * s);
      src.getContext('2d').drawImage(img, 0, 0, src.width, src.height);
      URL.revokeObjectURL(img.src);
      // 撮ったままの写真を取っておき、紙を見つけてまっすぐなA4に直す
      orig.width = src.width; orig.height = src.height;
      orig.getContext('2d').drawImage(src, 0, 0);
      if (cornerMode) exitCorner();
      quad = detectPaper();
      if (quad) {
        var a4 = applyQuad(quad);
        toast('紙を見つけて、まっすぐ' + (a4 ? 'なA4' : '') + 'に直しました。ずれているときは「かど直し」で四すみを直せます。', 7000);
      } else {
        loadSource();
        toast('紙のふちを自動で見つけられなかったので、写真のまま使います。「かど直し」で紙の四すみを指定すると、まっすぐに直せます。', 9000);
      }
    };
    img.onerror = function () { alert('この写真は開けませんでした。JPEG か PNG の写真をえらんでください。'); };
    img.src = URL.createObjectURL(f);
    e.target.value = '';
  }
  $('photoFile').addEventListener('change', onFile);
  $('cameraFile').addEventListener('change', onFile);
  $('settingsBtn').addEventListener('click', function () {
    $('settings').hidden = !$('settings').hidden;
    $('settingsBtn').textContent = $('settings').hidden ? 'けしかた ▼' : 'けしかた ▲';
    if (srcData) fit();
  });

  $('rotateBtn').addEventListener('click', function () {
    var t = document.createElement('canvas');
    t.width = src.height; t.height = src.width;
    var c = t.getContext('2d');
    c.translate(t.width, 0); c.rotate(Math.PI / 2);
    c.drawImage(src, 0, 0);
    src.width = t.width; src.height = t.height;
    src.getContext('2d').drawImage(t, 0, 0);
    loadSource();
  });

  // ---------- 紙を見つけて、まっすぐなA4に直す ----------
  var orig = document.createElement('canvas');   // 撮ったままの写真(縮小済み)
  var quad = null;                               // 紙の四すみ(orig の座標。左上・右上・右下・左下)
  var cornerMode = false, cq = null, dragIdx = -1;
  var detailOpen = false;                        // こまかく直す道具を出しているか

  function detectPaper() {
    var S = Math.max(1, Math.max(orig.width, orig.height) / 320);
    var sw = Math.round(orig.width / S), sh = Math.round(orig.height / S);
    var small = document.createElement('canvas'); small.width = sw; small.height = sh;
    var sc = small.getContext('2d');
    sc.imageSmoothingQuality = 'high';
    sc.drawImage(orig, 0, 0, sw, sh);
    var p = sc.getImageData(0, 0, sw, sh).data, g = new Uint8Array(sw * sh);
    for (var i = 0; i < sw * sh; i++) g[i] = (p[i * 4] * 299 + p[i * 4 + 1] * 587 + p[i * 4 + 2] * 114) / 1000;
    var q = Scan.detect(g, sw, sh);
    if (!q) return null;
    var cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    // 机が写りこまないよう、ほんの少し内側に寄せてから元の大きさの座標に戻す
    return q.map(function (c) {
      return [(c[0] + (cx - c[0]) * 0.012 + 0.5) * orig.width / sw, (c[1] + (cy - c[1]) * 0.012 + 0.5) * orig.height / sh];
    });
  }

  // 四すみ q で切り取り、まっすぐに直したものを作業用の写真にする。A4にそろえたら true
  function applyQuad(q) {
    var size = Scan.outputSize(q, MAX_SIDE);
    var od = orig.getContext('2d').getImageData(0, 0, orig.width, orig.height);
    var out = Scan.warp(od.data, orig.width, orig.height, q, size.w, size.h);
    src.width = size.w; src.height = size.h;
    src.getContext('2d').putImageData(new ImageData(out, size.w, size.h), 0, 0);
    loadSource();
    return size.a4;
  }

  function setBars() {
    $('cornerBar').hidden = !cornerMode;
    $('toolBar').hidden = cornerMode;
    $('topBar').hidden = cornerMode || !detailOpen;
    $('detailBtn').classList.toggle('on', detailOpen);
    if (cornerMode || !detailOpen) { $('settings').hidden = true; $('settingsBtn').textContent = 'けしかた ▼'; }
  }
  function enterCorner() {
    if (!orig.width) return;
    cornerMode = true; drawing = null;
    var w = orig.width, h = orig.height;
    cq = (quad || [[w * 0.06, h * 0.06], [w * 0.94, h * 0.06], [w * 0.94, h * 0.94], [w * 0.06, h * 0.94]]).map(function (c) { return c.slice(); });
    view.width = w; view.height = h;
    setBars(); fit(); render();
  }
  function exitCorner() {
    cornerMode = false; dragIdx = -1;
    setBars();
  }
  $('detailBtn').addEventListener('click', function () {
    detailOpen = !detailOpen;
    setBars();
    if (srcData) fit();
  });
  $('cornerBtn').addEventListener('click', function () {
    if (ops.length && !confirm('かどを直すと、消しゴム・書きかえは取り消されます。よろしいですか?')) return;
    enterCorner();
  });
  $('cornerOk').addEventListener('click', function () {
    quad = cq; exitCorner();
    applyQuad(quad);
  });
  $('cornerFull').addEventListener('click', function () {
    quad = null; exitCorner();
    src.width = orig.width; src.height = orig.height;
    src.getContext('2d').drawImage(orig, 0, 0);
    loadSource();
  });
  $('cornerCancel').addEventListener('click', function () {
    exitCorner();
    view.width = src.width; view.height = src.height;
    fit(); render();
  });

  function drawCorners() {
    var r = view.getBoundingClientRect(), k = view.width / (r.width || view.width);   // 画面の1pxが写真の何pxか
    vctx.drawImage(orig, 0, 0);
    vctx.save();
    vctx.fillStyle = 'rgba(0,0,0,.45)';
    vctx.beginPath();
    vctx.rect(0, 0, view.width, view.height);
    vctx.moveTo(cq[0][0], cq[0][1]);
    for (var i = 3; i >= 0; i--) vctx.lineTo(cq[i][0], cq[i][1]);
    vctx.closePath();
    vctx.fill('evenodd');
    vctx.strokeStyle = '#ff5a3c'; vctx.lineWidth = 3 * k;
    vctx.beginPath();
    cq.forEach(function (c, j) { if (j) vctx.lineTo(c[0], c[1]); else vctx.moveTo(c[0], c[1]); });
    vctx.closePath(); vctx.stroke();
    cq.forEach(function (c) {
      vctx.beginPath(); vctx.arc(c[0], c[1], 13 * k, 0, Math.PI * 2);
      vctx.fillStyle = 'rgba(255,90,60,.35)'; vctx.fill(); vctx.stroke();
    });
    vctx.restore();
  }

  function loadSource() {
    var w = src.width, h = src.height;
    view.width = proc.width = w; view.height = proc.height = h;
    srcData = src.getContext('2d').getImageData(0, 0, w, h);
    bg = estimateBackground(w, h);
    ops = [];
    view.hidden = false; $('photoEmpty').hidden = true;
    fit();
    process();
    setEnabled(true);
  }

  // 紙そのものの明るさを場所ごとに見積もる(かげ・照明むらを消すため)
  function estimateBackground(w, h) {
    var S = 16, sw = Math.max(1, Math.round(w / S)), sh = Math.max(1, Math.round(h / S));
    var small = document.createElement('canvas'); small.width = sw; small.height = sh;
    var sc = small.getContext('2d');
    sc.imageSmoothingQuality = 'high';
    sc.drawImage(src, 0, 0, sw, sh);
    var d = sc.getImageData(0, 0, sw, sh), p = d.data, n = sw * sh;
    var g = new Uint8Array(n), out = new Uint8Array(n), i, x, y;
    for (i = 0; i < n; i++) g[i] = (p[i * 4] * 299 + p[i * 4 + 1] * 587 + p[i * 4 + 2] * 114) / 1000;
    // まわりで一番明るい値をとる(字の部分を紙の明るさでうめる)
    var R = 3;
    for (y = 0; y < sh; y++) for (x = 0; x < sw; x++) {
      var m = 0;
      for (var yy = Math.max(0, y - R); yy <= Math.min(sh - 1, y + R); yy++)
        for (var xx = Math.max(0, x - R); xx <= Math.min(sw - 1, x + R); xx++)
          if (g[yy * sw + xx] > m) m = g[yy * sw + xx];
      out[y * sw + x] = m;
    }
    for (i = 0; i < n; i++) { p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = out[i]; p[i * 4 + 3] = 255; }
    sc.putImageData(d, 0, 0);
    var big = document.createElement('canvas'); big.width = w; big.height = h;
    var bc = big.getContext('2d');
    bc.imageSmoothingQuality = 'high';
    bc.drawImage(small, 0, 0, w, h);
    var bd = bc.getImageData(0, 0, w, h).data, res = new Uint8Array(w * h);
    for (i = 0; i < w * h; i++) res[i] = bd[i * 4] || 1;
    return res;
  }

  // えんぴつ(うすい線)・色ペンを白くする
  function process() {
    if (!srcData) return;
    var w = src.width, h = src.height, s = srcData.data;
    var out = new ImageData(w, h), o = out.data;
    var v = +$('pencil').value, useShadow = $('shadow').checked, dropColor = $('color').checked;
    var cutoff = 255 - v * 2;       // これより明るい画素は白にする
    for (var i = 0, j = 0; i < w * h; i++, j += 4) {
      var r = s[j], g = s[j + 1], b = s[j + 2];
      var gray = (r * 299 + g * 587 + b * 114) / 1000;
      var n = useShadow ? Math.min(255, gray * 255 / bg[i]) : gray;
      var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      var white = n >= cutoff || (dropColor && mx - mn > 60 && n > 40);
      if (white) { o[j] = o[j + 1] = o[j + 2] = 255; }
      else {
        var t = Math.min(255, n * 255 / cutoff);   // 残す線は白との境目をなめらかに
        var k = gray > 0 ? t / gray : 1;
        o[j] = Math.min(255, r * k); o[j + 1] = Math.min(255, g * k); o[j + 2] = Math.min(255, b * k);
      }
      o[j + 3] = 255;
    }
    proc.getContext('2d').putImageData(out, 0, 0);
    render();
  }

  var pending = false;
  function scheduleProcess() {
    $('pencilVal').textContent = $('pencil').value;
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; process(); });
  }
  $('pencil').addEventListener('input', scheduleProcess);
  $('shadow').addEventListener('change', scheduleProcess);
  $('color').addEventListener('change', scheduleProcess);

  function drawOp(c, op) {
    c.fillStyle = '#fff'; c.strokeStyle = '#fff';
    if (op.type === 'stroke') {
      c.lineWidth = op.size; c.lineCap = 'round'; c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(op.pts[0][0], op.pts[0][1]);
      for (var i = 1; i < op.pts.length; i++) c.lineTo(op.pts[i][0], op.pts[i][1]);
      if (op.pts.length === 1) c.lineTo(op.pts[0][0] + 0.1, op.pts[0][1]);
      c.stroke();
      return;
    }
    c.fillRect(op.x, op.y, op.w, op.h);
    if (op.type === 'text' && op.text) drawText(c, op);
  }

  function drawText(c, op) {
    var chars = Array.from(op.text), fam = FONTS[op.font] || FONTS.kyokasho, size;
    c.fillStyle = '#111'; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (op.vertical) {
      var cell = op.h / chars.length;
      size = Math.min(op.w * (op.tight ? 1.05 : 0.9), cell * (op.tight ? 1 : 0.9));
      c.font = size + 'px ' + fam;
      chars.forEach(function (ch, i) { c.fillText(ch, op.x + op.w / 2, op.y + cell * (i + 0.5)); });
    } else {
      // tight: 元の文字をぴったり囲んだ四角(AI)。数字は字の高さが低いので、その分大きく書く
      size = op.h * (op.tight ? (/^[0-9.,]+$/.test(op.text) ? 1.22 : 1.0) : 0.82);
      c.font = size + 'px ' + fam;
      var tw = c.measureText(op.text).width;
      var maxW = op.w * (op.tight ? 1.12 : 0.95);
      if (tw > maxW) { size *= maxW / tw; c.font = size + 'px ' + fam; }
      c.fillText(op.text, op.x + op.w / 2, op.y + op.h / 2 + size * 0.04);
    }
  }

  function render() {
    if (cornerMode) { drawCorners(); return; }
    vctx.drawImage(proc, 0, 0);
    ops.forEach(function (op) { drawOp(vctx, op); });
    if (drawing) {
      if (drawing.type === 'stroke') drawOp(vctx, drawing);
      else {   // 囲んでいる途中の枠
        vctx.save();
        vctx.setLineDash([10, 6]); vctx.lineWidth = Math.max(2, view.width / 600);
        vctx.strokeStyle = drawing.type === 'text' ? '#d33' : '#27c';
        vctx.strokeRect(drawing.x, drawing.y, drawing.w, drawing.h);
        vctx.restore();
      }
    }
    $('undoBtn').disabled = ops.length === 0;
    printDirty = true;
  }

  // ---------- 表示の拡大・移動(指2本 / マウスホイール) ----------
  var stage = $('stage');
  var tf = { s: 1, x: 0, y: 0 }, fitScale = 1;
  function applyTf() { view.style.transform = 'translate(' + tf.x + 'px,' + tf.y + 'px) scale(' + tf.s + ')'; }
  function fit() {
    var W = stage.clientWidth, H = stage.clientHeight;
    if (!W || !H || !view.width) return;
    fitScale = Math.min(W / view.width, H / view.height);
    tf.s = fitScale; tf.x = (W - view.width * tf.s) / 2; tf.y = (H - view.height * tf.s) / 2;
    applyTf();
  }
  // 画面上の点 (cx, cy) を動かさずに倍率を変える
  function zoomAt(cx, cy, ns) {
    var r = stage.getBoundingClientRect();
    ns = Math.max(fitScale * 0.8, Math.min(fitScale * 12, ns));
    var px = (cx - r.left - tf.x) / tf.s, py = (cy - r.top - tf.y) / tf.s;
    tf.x = cx - r.left - px * ns; tf.y = cy - r.top - py * ns; tf.s = ns;
    applyTf();
  }
  $('fitBtn').addEventListener('click', fit);
  window.addEventListener('resize', function () { if (srcData) fit(); scaleSheets(); });
  stage.addEventListener('wheel', function (e) {
    if (!srcData) return;
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, tf.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
  }, { passive: false });

  function pos(e) {
    var r = view.getBoundingClientRect();
    return [(e.clientX - r.left) * view.width / r.width, (e.clientY - r.top) * view.height / r.height];
  }
  function tool() { return document.querySelector('input[name=tool]:checked').value; }

  var pointers = new Map();   // いま触れている指
  var pinch = null;           // 指2本の操作中
  var blocked = false;        // 指2本の操作のあと、全部の指が離れるまで描かない

  stage.addEventListener('pointerdown', function (e) {
    if (!srcData || $('textDlg').open) return;
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* 取れなくても動く */ }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size >= 2) {             // 2本目の指: 描きかけを捨てて拡大・移動に切り替える
      drawing = null; blocked = true; dragIdx = -1;
      var a = Array.from(pointers.values());
      pinch = { d: Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1, s: tf.s,
        mx: (a[0][0] + a[1][0]) / 2, my: (a[0][1] + a[1][1]) / 2 };
      render();
      return;
    }
    if (blocked) return;
    if (cornerMode) {                     // かど直し: いちばん近いかどをつかむ
      var cp = pos(e), bestD = Infinity;
      cq.forEach(function (c, j) { var dd = Math.hypot(c[0] - cp[0], c[1] - cp[1]); if (dd < bestD) { bestD = dd; dragIdx = j; } });
      return;
    }
    var p = pos(e), t = tool();
    if (t === 'eraser') {
      var r = view.getBoundingClientRect();
      drawing = { type: 'stroke', pts: [p], size: +$('eraserSize').value * view.width / r.width };
    } else drawing = { type: t, x0: p[0], y0: p[1], x: p[0], y: p[1], w: 0, h: 0 };
    render();
  });
  stage.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pointers.size >= 2) {
      var a = Array.from(pointers.values());
      var d = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1;
      var mx = (a[0][0] + a[1][0]) / 2, my = (a[0][1] + a[1][1]) / 2;
      tf.x += mx - pinch.mx; tf.y += my - pinch.my;       // 移動
      zoomAt(mx, my, pinch.s * d / pinch.d);              // 拡大
      pinch.mx = mx; pinch.my = my;
      return;
    }
    if (cornerMode) {
      if (dragIdx < 0 || blocked) return;
      var mp = pos(e);
      cq[dragIdx] = [Math.max(0, Math.min(view.width, mp[0])), Math.max(0, Math.min(view.height, mp[1]))];
      render();
      return;
    }
    if (!drawing) return;
    var p = pos(e);
    if (drawing.type === 'stroke') drawing.pts.push(p);
    else {
      drawing.x = Math.min(drawing.x0, p[0]); drawing.y = Math.min(drawing.y0, p[1]);
      drawing.w = Math.abs(p[0] - drawing.x0); drawing.h = Math.abs(p[1] - drawing.y0);
    }
    render();
  });
  function finish() {
    if (!drawing) return;
    var d = drawing; drawing = null;
    if (d.type === 'stroke') { ops.push(d); render(); return; }
    if (d.w < 6 || d.h < 6) { render(); return; }   // 小さすぎる枠は押しまちがいとして無視
    var op = { type: d.type, x: d.x, y: d.y, w: d.w, h: d.h };
    if (d.type === 'rect') { ops.push(op); render(); return; }
    askText(op);
  }
  function release(e, commit) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    dragIdx = -1;
    if (blocked) { if (pointers.size === 0) blocked = false; return; }
    if (commit) finish(); else { drawing = null; render(); }
  }
  stage.addEventListener('pointerup', function (e) { release(e, true); });
  stage.addEventListener('pointercancel', function (e) { release(e, false); });

  // 書きかえる文字を聞く
  var pendingText = null;
  function askText(op) {
    pendingText = op;
    drawing = { type: 'text', x: op.x, y: op.y, w: op.w, h: op.h };   // 枠を出したままにする
    render();
    $('tText').value = '';
    $('tVertical').checked = op.h > op.w * 1.5;
    $('textDlg').returnValue = 'cancel';
    $('textDlg').showModal();
    $('tText').focus();
  }
  $('tRandom').addEventListener('click', function () {
    var d = +$('tDigits').value;
    var lo = d === 1 ? 1 : Math.pow(10, d - 1), hi = Math.pow(10, d) - 1;
    $('tText').value = String(lo + Math.floor(Math.random() * (hi - lo + 1)));
  });
  $('textDlg').addEventListener('close', function () {
    var op = pendingText; pendingText = null; drawing = null;
    if (op && $('textDlg').returnValue === 'ok') {
      op.text = $('tText').value.trim();
      op.vertical = $('tVertical').checked;
      op.font = $('tFont').value;
      ops.push(op);
    }
    render();
  });

  $('undoBtn').addEventListener('click', function () {
    var last = ops.pop();   // AIがまとめて入れた分は、まとめて取り消す
    if (last && last.batch) while (ops.length && ops[ops.length - 1].batch === last.batch) ops.pop();
    render();
  });
  $('resetBtn').addEventListener('click', function () {
    if (ops.length && confirm('消しゴム・書きかえをすべて取り消しますか?')) { ops = []; render(); }
  });
  // 保存・共有: スマホでは共有の画面(写真に保存・プリンターのアプリ・コンビニ印刷のアプリへ送る)を出す
  // A4のPDFにして出す
  $('saveBtn').addEventListener('click', function () {
    var b64 = view.toDataURL('image/jpeg', 0.9).split(',')[1], bin = atob(b64);
    var jpeg = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) jpeg[i] = bin.charCodeAt(i);
    var blob = new Blob([Scan.pdf(jpeg, view.width, view.height)], { type: 'application/pdf' });
    var name = 'shukudai_' + new Date().toISOString().slice(0, 10) + '.pdf';
    var file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(function () { /* 共有をやめただけ */ });
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  });

  // 印刷: 拡大表示のまま印刷すると切れるので、仕上がりを1枚の画像にしてから印刷する
  function updatePrintImg() {
    if (!srcData || !printDirty || cornerMode) return;
    $('printImg').src = view.toDataURL('image/jpeg', 0.92);
    printDirty = false;
  }
  // 押してすぐ印刷画面を出せるよう、手を止めたときに用意しておく
  setInterval(function () { if (printDirty && !drawing && !pinch) updatePrintImg(); }, 1200);
  $('printPhotoBtn').addEventListener('click', function () {
    updatePrintImg();
    var img = $('printImg');
    if (img.complete && img.naturalWidth) window.print();
    else img.onload = function () { img.onload = null; window.print(); };
  });

  // ---------- AIで類題を作る(Claude API をこの端末から直接呼ぶ) ----------
  // APIキーはこの端末のブラウザーの中(localStorage)にだけ保存する。プログラムやリポジトリには入れない。
  var AI_MODEL = 'claude-opus-5-5';
  var AI_KEY_NAME = 'shukudai_maker_api_key';
  var AI_GRADE_NAME = 'shukudai_maker_grade';
  var AI_REQ_NAME = 'shukudai_maker_request';
  var BOX = { x: { type: 'integer' }, y: { type: 'integer' }, w: { type: 'integer' }, h: { type: 'integer' } };
  var AI_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['erase', 'replace', 'note'],
    properties: {
      erase: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, required: ['x', 'y', 'w', 'h'], properties: BOX }
      },
      replace: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false, required: ['x', 'y', 'w', 'h', 'original', 'new_text', 'vertical'],
          properties: Object.assign({ original: { type: 'string' }, new_text: { type: 'string' }, vertical: { type: 'boolean' } }, BOX)
        }
      },
      note: { type: 'string' }
    }
  };

  function aiPrompt(w, h, doErase, doReplace, request, grade) {
    return [
      'この画像は、日本の小学生の宿題プリント(または問題集のページ)を撮影した写真です。画像の大きさは 横' + w + 'px × 縦' + h + 'px です。',
      'この写真をもとに、同じ形式・同じレベルの新しい宿題を作ります。アプリが写真の上に白い四角を重ね、その上に新しい文字を書きます。あなたには、その四角の位置と新しい文字を決めてもらいます。',
      '座標はすべてこの画像のピクセル座標(左上が原点、x・y は四角の左上、w・h は幅と高さ)で答えてください。',
      grade === 'auto' ? 'この宿題のレベル(学年・単元)は、プリントの内容から判断してください。' : 'この宿題をする子どもは、日本の小学' + grade + '年生です。',
      '写真の中の白くぬりつぶされた部分は、保護者が先にかくした所です。そこは無視してください。',
      '',
      '## erase(消す場所)',
      doErase
        ? '子どもが手で書きこんだもの(答え、途中の計算、筆算の書きこみ、なぞり書き)と、先生の丸つけ・採点・コメントを囲む四角を挙げてください。印刷された問題文・枠線・下線・かっこ・問題番号は消してはいけないので、四角に入れないでください。印刷と重なる場合は、四角を小さく分けて印刷をよけてください。名前らんに書かれた名前も消してください。'
        : '今回は使いません。空の配列にしてください。',
      '',
      '## replace(書きかえる場所)',
      doReplace
        ? [
          grade === 'auto'
            ? '新しい問題は、元の問題と同じ学年・同じ単元・同じ難しさにそろえます。漢字は、元のプリントに出ている漢字と同じ学年で習う漢字(学年別漢字配当表)から出題し、それより上の学年で習う漢字は使いません。計算も、元のプリントで扱っている範囲をこえないようにしてください。'
            : '新しい問題は、小学' + grade + '年生の学習範囲に合わせます。漢字は、学年別漢字配当表で小学' + grade + '年生までに習う漢字だけを使い、主に' + grade + '年生で習う漢字から出題してください。まだ習わない漢字は使いません。計算も小学' + grade + '年生で習う範囲をこえないようにしてください。',
          '問題の中身を決めている印刷の数字・漢字・ことばを、同じレベルの別のものに入れかえます。1か所ごとに、元の文字をぴったり囲む四角と、元の文字(original)、新しい文字(new_text)を挙げてください。',
          '- 計算問題: けた数、くり上がり・くり下がりの有無、わり算のあまりの有無、小数・分数の形など、難しさを元の問題とそろえる。ひき算は答えが負にならないように、わり算は元があまりなしなら新しい問題もあまりなしにする。数字は1つずつ別の四角にする(演算記号や「=」は四角に入れない)。',
          '- 漢字の問題: 同じ学年で習う別の漢字・ことばにする。読みがなから漢字を書かせる問題は、読みがなのほうを入れかえる。文字数はなるべく元と同じにする。',
          '- 文章題: 数字だけを入れかえ、話のつじつまが合うようにする。',
          '- 問題番号、題名、説明文、名前らん、単位、演算記号は入れかえない。',
          '- 四角は元の文字の高さ・幅にぴったり合わせる(新しい文字は四角の高さに合わせた大きさで書かれる)。たて書きの文字は vertical を true にする。',
          '- 元と同じ問題にはしない。同じページの中で同じ問題をくり返さない。'
        ].join('\n')
        : '今回は使いません。空の配列にしてください。',
      '',
      '## note',
      'どんな問題のプリントと判断したか、保護者への注意点があれば、日本語で1〜2文で書いてください。宿題のプリントではない写真や、読み取れない写真の場合は、erase と replace を空にして、その理由を書いてください。',
      request ? '\n## 保護者からの注文\n' + request : ''
    ].join('\n');
  }

  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer);
    if (ms !== 0) toast.timer = setTimeout(function () { t.hidden = true; }, ms || 6000);
  }
  $('toast').addEventListener('click', function () { $('toast').hidden = true; });

  function aiError(status, body) {
    var detail = body && body.error && body.error.message ? body.error.message : '';
    if (status === 401) return 'APIキーが正しくないようです。もう一度ボタンを押して、キーを入れなおしてください。';
    if (status === 403) return 'このAPIキーでは使えませんでした。キーの権限を確認してください。\n' + detail;
    if (status === 429) return 'いま混みあっているか、利用の上限に達しました。少し待ってからもう一度お試しください。';
    if (status === 400 && /credit|billing/i.test(detail)) return 'APIの残高が足りないようです。Anthropic Console で残高を確認してください。';
    if (status >= 500) return 'AIのサーバーが一時的に使えません。少し待ってからもう一度お試しください。';
    return 'AIの呼び出しに失敗しました(' + status + ')。\n' + detail;
  }

  function clampBox(b, pad) {
    var x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
    var x2 = Math.min(view.width, b.x + b.w + pad), y2 = Math.min(view.height, b.y + b.h + pad);
    return x2 - x >= 4 && y2 - y >= 4 ? { x: x, y: y, w: x2 - x, h: y2 - y } : null;
  }

  var aiBusy = false, aiBatch = 0;
  function aiButtons(disabled, busyId) {
    ['aiAgainBtn', 'aiNewBtn'].forEach(function (id) { $(id).disabled = disabled; $(id).classList.toggle('busy', id === busyId); });
  }
  function runAi(key, doErase, doReplace, request, grade) {
    if (aiBusy || !srcData) return;
    aiBusy = true; aiButtons(true, doReplace ? 'aiNewBtn' : 'aiAgainBtn');
    toast('AIが宿題を読んでいます…(1分ほどかかることがあります)', 0);
    var w = src.width, h = src.height;
    // AIには元の写真を送る。ただし、先に手で消した所・書きかえた所は白くして送る(名前などをかくせる)
    var send = document.createElement('canvas'); send.width = w; send.height = h;
    var sctx = send.getContext('2d');
    sctx.drawImage(src, 0, 0);
    ops.forEach(function (op) { drawOp(sctx, op); });
    var b64 = send.toDataURL('image/jpeg', 0.85).split(',')[1];
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 240000);
    fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: 16000,
        // 断られた場合の別モデルへの自動切替(fallbacks)は使わず、下で案内を出す
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: AI_SCHEMA } },
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64 } },
            { type: 'text', text: aiPrompt(w, h, doErase, doReplace, request, grade) }
          ]
        }]
      })
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (body) {
        if (!res.ok) {
          if (res.status === 401) localStorage.removeItem(AI_KEY_NAME);
          throw new Error(aiError(res.status, body));
        }
        return body;
      });
    }).then(function (msg) {
      if (msg.stop_reason === 'refusal') throw new Error('AIがこの写真の処理を引き受けませんでした。別の写真でお試しください。');
      if (msg.stop_reason === 'max_tokens') throw new Error('問題が多すぎて、AIの答えが途中で切れました。写真を半分ずつに分けてお試しください。');
      var text = (msg.content || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('');
      var out = JSON.parse(text);
      // 写真を回したり入れかえたりしていたら、座標が合わないので使わない
      if (src.width !== w || src.height !== h) throw new Error('AIの処理中に写真が変わったため、結果を使いませんでした。');
      var batch = ++aiBatch, nE = 0, nR = 0;
      (out.erase || []).forEach(function (b) {
        var c = clampBox(b, 3);
        if (c) { ops.push({ type: 'rect', x: c.x, y: c.y, w: c.w, h: c.h, batch: batch }); nE++; }
      });
      (out.replace || []).forEach(function (r) {
        var c = clampBox(r, 2);
        if (c && r.new_text) {
          ops.push({ type: 'text', x: c.x, y: c.y, w: c.w, h: c.h, text: r.new_text, vertical: !!r.vertical, font: 'kyokasho', tight: true, batch: batch });
          nR++;
        }
      });
      render();
      var u = msg.usage || {};
      toast((nE || nR ? '書きこみ ' + nE + ' か所を消し、' + nR + ' か所を' + (doReplace ? 'ちがう問題に' : '') + '書きかえました。ずれた所は「戻す」(AIの分をまとめて取り消し)や手直しで直せます。' : 'AIは書きかえる所を見つけられませんでした。') +
        (out.note ? '\n' + out.note : '') +
        (u.input_tokens ? '\n(使用量: 入力 ' + u.input_tokens + ' / 出力 ' + u.output_tokens + ' トークン)' : ''), 15000);
    }).catch(function (e) {
      toast(e.name === 'AbortError' ? '時間がかかりすぎたため中止しました。もう一度お試しください。'
        : e instanceof SyntaxError ? 'AIの答えを読み取れませんでした。もう一度お試しください。'
          : e instanceof TypeError ? 'AIに接続できませんでした。通信の状態を確認してください。'
            : e.message, 12000);
    }).then(function () {
      clearTimeout(timer);
      aiBusy = false; aiButtons(!srcData);
    });
  }

  // 丸いボタン1つで実行する。キーが未登録のときだけ、せっていの画面を出す
  var aiPending = null;   // せっていを保存したあとに実行するモード
  function aiSaved() {
    return { key: localStorage.getItem(AI_KEY_NAME) || '', grade: localStorage.getItem(AI_GRADE_NAME) || 'auto', request: localStorage.getItem(AI_REQ_NAME) || '' };
  }
  function openAiDlg(mode) {
    var s = aiSaved();
    aiPending = mode;
    $('aiKey').value = '';
    $('aiKey').placeholder = s.key ? '保存済み(変えるときだけ入力)' : 'sk-ant-... をはりつける';
    $('aiForget').hidden = !s.key;
    $('aiKeyHelp').open = !s.key;
    $('aiGrade').value = s.grade;
    $('aiRequest').value = s.request;
    $('aiOk').textContent = mode ? 'AIにたのむ' : 'ほぞんする';
    $('aiDlg').returnValue = 'cancel';
    $('aiDlg').showModal();
  }
  // again: 書きこみだけ消して同じ問題をもう一度 / new: 書きこみを消して、ちがう問題に入れかえる
  function startAi(mode) {
    var s = aiSaved();
    if (!s.key) { openAiDlg(mode); return; }
    runAi(s.key, true, mode === 'new', s.request, s.grade);
  }
  $('aiAgainBtn').addEventListener('click', function () { startAi('again'); });
  $('aiNewBtn').addEventListener('click', function () { startAi('new'); });
  $('aiSetBtn').addEventListener('click', function () { openAiDlg(null); });
  $('aiForget').addEventListener('click', function () {
    localStorage.removeItem(AI_KEY_NAME);
    $('aiKey').placeholder = 'sk-ant-... をはりつける';
    $('aiForget').hidden = true;
  });
  $('aiDlg').addEventListener('close', function () {
    var mode = aiPending; aiPending = null;
    if ($('aiDlg').returnValue !== 'ok') return;
    var typed = $('aiKey').value.trim();
    if (typed) localStorage.setItem(AI_KEY_NAME, typed);
    localStorage.setItem(AI_GRADE_NAME, $('aiGrade').value);
    localStorage.setItem(AI_REQ_NAME, $('aiRequest').value.trim());
    if (!mode) { toast('ほぞんしました。'); return; }
    if (!aiSaved().key) { toast('APIキーが入っていません。もう一度ボタンを押して、キーを入れてください。', 10000); return; }
    startAi(mode);
  });

  // =====================================================
  // ② 計算ドリル
  // =====================================================
  // 紙(A4)の見本を画面の幅に合わせて縮める(印刷には影響しない)
  function scaleSheets() {
    var z = Math.min(1, (document.documentElement.clientWidth - 20) / 794);
    document.querySelectorAll('.sheet').forEach(function (el) { el.style.zoom = z; });
  }

  function head(title) {
    return '<div class="page-head"><span class="title">' + esc(title) + '</span>' +
      '<span class="name">　　月　　日　　なまえ(　　　　　　　　　　)</span></div>';
  }

  function makeDrill() {
    var list = Drill.generate({
      op: $('dOp').value, size: $('dSize').value, carry: $('dCarry').value, count: +$('dCount').value
    });
    var form = $('dForm').value, title = $('dTitle').value || 'けいさんドリル';
    var html = '<div class="page">' + head(title) + '<div class="' + form + '">';
    list.forEach(function (p, i) {
      var n = '<span class="num">(' + (i + 1) + ')</span>';
      if (form === 'yoko') {
        html += '<div class="q">' + n + '<span>' + p.a + ' ' + p.sym + ' ' + p.b + ' ＝</span></div>';
      } else if (p.op === 'div') {
        html += '<div class="q">' + n + '<div class="divi"><span>' + p.b + '</span><span class="dd">' + p.a + '</span></div></div>';
      } else {
        html += '<div class="q">' + n + '<div class="body"><div>' + p.a + '</div>' +
          '<div class="l2"><span>' + p.sym + '</span><span>' + p.b + '</span></div></div></div>';
      }
    });
    html += '</div></div>';
    if ($('dAnswer').checked) {
      html += '<div class="page">' + head(title + '(こたえ)') + '<div class="answers">';
      list.forEach(function (p, i) {
        html += '<div><span class="num">(' + (i + 1) + ')</span> ' + p.a + ' ' + p.sym + ' ' + p.b + ' ＝ <b>' + p.ans + '</b></div>';
      });
      html += '</div></div>';
    }
    $('drillSheet').innerHTML = html;
  }
  ['dOp', 'dSize', 'dCarry', 'dCount', 'dForm', 'dAnswer'].forEach(function (id) { $(id).addEventListener('change', makeDrill); });
  $('dTitle').addEventListener('input', function () {
    // 題名だけ変えたときは問題を作りなおさない
    var t = $('dTitle').value || 'けいさんドリル';
    $('drillSheet').querySelectorAll('.title').forEach(function (el, i) { el.textContent = i === 0 ? t : t + '(こたえ)'; });
  });
  $('dMake').addEventListener('click', makeDrill);
  $('dPrint').addEventListener('click', function () { window.print(); });
  makeDrill();

  // =====================================================
  // ③ 漢字プリント
  // =====================================================
  var GRADE1 = '一右雨円王音下火花貝学気九休玉金空月犬見五口校左三山子四糸字耳七車手十出女小上森人水正生青夕石赤千川先早草足村大男竹中虫町天田土二日入年白八百文木本名目立力林六';

  function parseKanji() {
    return $('kText').value.split(/[\s、,]+/).filter(Boolean).map(function (tok) {
      var m = tok.split(/[=＝]/);
      return { word: m[0], yomi: m[1] || '' };
    }).filter(function (k) { return k.word; });
  }
  function boxes(chars, cls) {
    return '<div class="kgroup">' + chars.map(function (ch) {
      return '<div class="kbox ' + cls + '"><span>' + esc(ch) + '</span></div>';
    }).join('') + '</div>';
  }

  function makeKanji() {
    var items = parseKanji(), mode = $('kMode').value, title = $('kTitle').value || 'かんじプリント';
    var html = '<div class="page">' + head(title);
    if (mode === 'practice') {
      items.forEach(function (k) {
        var chars = Array.from(k.word).slice(0, 5), blank = chars.map(function () { return ''; });
        var groups = Math.max(3, Math.floor(10 / chars.length));
        html += '<div class="krow"><div class="kyomi">' + esc(k.yomi) + '</div>' + boxes(chars, '') + boxes(chars, 'trace');
        for (var i = 2; i < groups; i++) html += boxes(blank, '');
        html += '</div>';
      });
    } else {
      var t = items.filter(function (k) { return k.yomi; });
      html += '<div class="ktest">';
      t.forEach(function (k, i) {
        html += '<div class="item"><span class="num">(' + (i + 1) + ')</span><span class="yomi">' + esc(k.yomi) + '</span>' +
          boxes(Array.from(k.word).map(function () { return ''; }), '') + '</div>';
      });
      html += '</div></div><div class="page">' + head(title + '(こたえ)') + '<div class="ktest">';
      t.forEach(function (k, i) {
        html += '<div class="item"><span class="num">(' + (i + 1) + ')</span><span class="yomi">' + esc(k.yomi) + '</span>' +
          boxes(Array.from(k.word), '') + '</div>';
      });
      html += '</div>';
    }
    $('kanjiSheet').innerHTML = html + '</div>';
  }
  ['kText', 'kTitle'].forEach(function (id) { $(id).addEventListener('input', makeKanji); });
  $('kMode').addEventListener('change', makeKanji);
  $('kRandom').addEventListener('click', function () {
    var pool = Array.from(GRADE1), pick = [];
    while (pick.length < 10) pick.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    $('kText').value = pick.join(' ');
    $('kMode').value = 'practice';
    makeKanji();
  });
  $('kPrint').addEventListener('click', function () { window.print(); });
  makeKanji();
  scaleSheets();
})();
