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
    kyokasho: '"UD デジタル 教科書体 NK-R","UD Digi Kyokasho NK-R","HG教科書体","Hiragino Maru Gothic ProN","Yu Gothic",sans-serif',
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
    ['rotateBtn', 'saveBtn', 'printPhotoBtn', 'resetBtn', 'fitBtn'].forEach(function (id) { $(id).disabled = !on; });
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
      loadSource();
    };
    img.onerror = function () { alert('この写真は開けませんでした。JPEG か PNG の写真をえらんでください。'); };
    img.src = URL.createObjectURL(f);
    e.target.value = '';
  }
  $('photoFile').addEventListener('change', onFile);
  $('cameraFile').addEventListener('change', onFile);
  $('settingsBtn').addEventListener('click', function () {
    $('settings').hidden = !$('settings').hidden;
    $('settingsBtn').textContent = $('settings').hidden ? '消し方 ▼' : '消し方 ▲';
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
      size = Math.min(op.w * 0.9, cell * 0.9);
      c.font = size + 'px ' + fam;
      chars.forEach(function (ch, i) { c.fillText(ch, op.x + op.w / 2, op.y + cell * (i + 0.5)); });
    } else {
      size = op.h * 0.82;
      c.font = size + 'px ' + fam;
      var tw = c.measureText(op.text).width;
      if (tw > op.w * 0.95) { size *= op.w * 0.95 / tw; c.font = size + 'px ' + fam; }
      c.fillText(op.text, op.x + op.w / 2, op.y + op.h / 2 + size * 0.04);
    }
  }

  function render() {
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
      drawing = null; blocked = true;
      var a = Array.from(pointers.values());
      pinch = { d: Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1, s: tf.s,
        mx: (a[0][0] + a[1][0]) / 2, my: (a[0][1] + a[1][1]) / 2 };
      render();
      return;
    }
    if (blocked) return;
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

  $('undoBtn').addEventListener('click', function () { ops.pop(); render(); });
  $('resetBtn').addEventListener('click', function () {
    if (ops.length && confirm('消しゴム・書きかえをすべて取り消しますか?')) { ops = []; render(); }
  });
  // 保存・共有: スマホでは共有の画面(写真に保存・プリンターのアプリ・コンビニ印刷のアプリへ送る)を出す
  $('saveBtn').addEventListener('click', function () {
    view.toBlob(function (blob) {
      var name = 'shukudai_' + new Date().toISOString().slice(0, 10) + '.png';
      var file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file] }).catch(function () { /* 共有をやめただけ */ });
        return;
      }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    }, 'image/png');
  });

  // 印刷: 拡大表示のまま印刷すると切れるので、仕上がりを1枚の画像にしてから印刷する
  function updatePrintImg() {
    if (!srcData || !printDirty) return;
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
