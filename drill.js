// 計算ドリルの問題を作る(画面に依存しない部分)
(function (root) {
  'use strict';

  var SIZES = { '1x1': [1, 1], '2x1': [2, 1], '2x2': [2, 2], '3x2': [3, 2], '3x3': [3, 3] };
  var SYMBOL = { add: '＋', sub: '－', mul: '×', div: '÷' };

  function rnd(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  function range(d) { return d === 1 ? [1, 9] : [Math.pow(10, d - 1), Math.pow(10, d) - 1]; }

  // くり上がりがあるか(どこかの位で 10 以上になる)
  function hasCarry(a, b) {
    while (a > 0 || b > 0) {
      if (a % 10 + b % 10 >= 10) return true;
      a = Math.floor(a / 10); b = Math.floor(b / 10);
    }
    return false;
  }
  // くり下がりがあるか(どこかの位で上の数字が小さい)
  function hasBorrow(a, b) {
    while (b > 0) {
      if (a % 10 < b % 10) return true;
      a = Math.floor(a / 10); b = Math.floor(b / 10);
    }
    return false;
  }

  // 1問作る。条件に合わなければ null
  function tryOne(op, size, carry) {
    var d = SIZES[size] || SIZES['1x1'];
    var ra = range(d[0]), rb = range(d[1]);
    var a, b, ans;
    if (op === 'add') {
      a = rnd(ra[0], ra[1]); b = rnd(rb[0], rb[1]); ans = a + b;
      if (carry === 'yes' && !hasCarry(a, b)) return null;
      if (carry === 'no' && hasCarry(a, b)) return null;
    } else if (op === 'sub') {
      a = rnd(ra[0], ra[1]); b = rnd(rb[0], rb[1]);
      if (a < b) { var t = a; a = b; b = t; }
      if (a === b) return null;
      ans = a - b;
      if (carry === 'yes' && !hasBorrow(a, b)) return null;
      if (carry === 'no' && hasBorrow(a, b)) return null;
    } else if (op === 'mul') {
      a = rnd(Math.max(2, ra[0]), ra[1]); b = rnd(Math.max(2, rb[0]), rb[1]); ans = a * b;
    } else { // div(あまりなし)
      b = rnd(Math.max(2, rb[0]), rb[1]);
      var lo, hi;
      if (size === '1x1') { lo = 1; hi = 9; }          // 九九の逆(81÷9 まで)
      else { lo = Math.max(2, Math.ceil(ra[0] / b)); hi = Math.floor(ra[1] / b); }
      if (hi < lo) return null;
      ans = rnd(lo, hi); a = ans * b;
    }
    return { op: op, sym: SYMBOL[op], a: a, b: b, ans: ans };
  }

  // opts: { op: 'add'|'sub'|'mul'|'div'|'mix', size, carry: 'any'|'yes'|'no', count }
  function generate(opts) {
    var list = [], seen = {}, tries = 0;
    var ops = ['add', 'sub', 'mul', 'div'];
    while (list.length < opts.count && tries < 20000) {
      tries++;
      var op = opts.op === 'mix' ? ops[rnd(0, 3)] : opts.op;
      // 条件を満たす問題が作れない組合せ(例: 1けたのひき算でくり下がりあり)は、途中から条件を外す
      var carry = tries > 10000 ? 'any' : opts.carry;
      var p = tryOne(op, opts.size, carry);
      if (!p) continue;
      var key = p.op + p.a + '_' + p.b;
      // 同じ問題はなるべく避ける(問題の種類が足りないときは重複を許す)
      if (seen[key] && tries < 15000) continue;
      seen[key] = true;
      list.push(p);
    }
    return list;
  }

  var api = { generate: generate, hasCarry: hasCarry, hasBorrow: hasBorrow, SYMBOL: SYMBOL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Drill = api;
})(this);
