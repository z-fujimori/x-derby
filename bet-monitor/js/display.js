/* display.js — 表示画面（観戦・プレイヤー向け） */
(function () {
  'use strict';

  var BS = window.BetState;
  var P = BS.NUM_PLAYERS, G = BS.NUM_GAMES, C = BS.NUM_CHOICES;
  var PHASE_LABEL = { setup: '開始前', betting: '受付中', locked: '締切', result: '結果', finished: '最終結果' };
  var ANIM_MS = 1000;

  var app = document.getElementById('app');
  var state = null;
  var lastUpdatedAt = null;
  var lastRendered = null;   // { phase, game } 前回描画時
  var animFrame = null;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function append(parent, children) {
    children.forEach(function (c) { if (c) parent.appendChild(c); });
    return parent;
  }

  /** 列幅に収まるよう持ち金の文字を横方向に圧縮（足りなければ縮小） */
  function fitText(node) {
    node.style.transform = '';
    node.style.fontSize = '';
    var parent = node.parentNode;
    if (!parent) return;
    var avail = parent.clientWidth * 0.94;
    var w = node.scrollWidth;
    if (w <= avail || w === 0) return;
    var scale = avail / w;
    var MIN_SQUEEZE = 0.66;
    if (scale >= MIN_SQUEEZE) {
      node.style.transform = 'scaleX(' + scale + ')';
    } else {
      var fs = parseFloat(getComputedStyle(node).fontSize);
      node.style.fontSize = (fs * scale / MIN_SQUEEZE) + 'px';
      node.style.transform = 'scaleX(' + MIN_SQUEEZE + ')';
    }
  }

  // ---------- ヘッダー ----------

  function header(st) {
    var h = el('header', 'header phase-' + st.phase);
    var left = el('div', 'h-left');
    if (st.phase === 'setup') left.appendChild(el('div', 'h-title', '賭けゲーム 点数モニター'));
    else if (st.phase === 'finished') left.appendChild(el('div', 'h-title', 'FINAL RESULT'));
    else left.appendChild(el('div', 'h-game', 'GAME ' + (st.currentGame + 1) + ' / ' + G));
    h.appendChild(left);

    h.appendChild(el('div', 'h-phase', PHASE_LABEL[st.phase]));

    var oddsWrap = el('div', 'h-odds');
    if (st.phase !== 'setup' && st.phase !== 'finished') {
      var last = BS.lastResult(st);
      for (var k = 0; k < C; k++) {
        var chip = el('div', 'odds-chip');
        chip.style.setProperty('--cc', BS.CHOICE_COLORS[k]);
        append(chip, [el('span', 'oc-name', st.settings.choices[k]),
          el('span', 'oc-odds', BS.formatOdds(st.settings.odds[st.currentGame][k]))]);
        if (st.phase === 'result' && last) chip.classList.add(last.winner === k ? 'win' : 'dim');
        oddsWrap.appendChild(chip);
      }
    }
    h.appendChild(oddsWrap);
    return h;
  }

  // ---------- プレイヤー列 ----------

  function columns(st, animate) {
    var wrap = el('main', 'columns');
    var s = st.settings, g = st.currentGame;
    var last = st.phase === 'result' ? BS.lastResult(st) : null;
    var balanceNodes = [];

    for (var i = 0; i < P; i++) {
      var p = s.players[i];
      var col = el('section', 'col');
      col.style.setProperty('--pc', p.color);
      var band = el('div', 'band');
      var name = el('div', 'p-name', p.name);
      var balBox = el('div', 'p-balance-box');
      var bal = el('div', 'p-balance');
      balBox.appendChild(bal);
      append(col, [band, name, balBox]);

      if (st.phase === 'setup') {
        bal.textContent = BS.formatNumber(s.initialBalance);
        col.appendChild(el('div', 'p-unit', s.unit));
      } else {
        var bet = last ? last.bets[i] : st.bets[i];
        var shownBalance = last ? last.balancesAfter[i] : st.balances[i];
        var baseBalance = last ? last.balancesBefore[i] : st.balances[i];
        if (baseBalance === 0) col.classList.add('broke');
        bal.textContent = BS.formatNumber(animate ? last.balancesBefore[i] : shownBalance);
        balanceNodes.push({ node: bal, from: last ? last.balancesBefore[i] : shownBalance, to: shownBalance });

        var badge = el('div', 'badge');
        if (bet.choice === null || bet.choice === undefined) {
          badge.classList.add('empty');
          badge.textContent = '？';
        } else {
          badge.textContent = s.choices[bet.choice];
          badge.style.setProperty('--cc', BS.CHOICE_COLORS[bet.choice]);
        }
        col.appendChild(badge);

        var amt = bet.amount;
        var betTxt = 'BET ' + (amt === null || amt === undefined ? '—' : BS.formatNumber(amt));
        col.appendChild(el('div', 'p-bet', betTxt));

        if (last) {
          var hit = bet.choice === last.winner;
          var d = last.balancesAfter[i] - last.balancesBefore[i];
          if (hit) col.classList.add('hit'); else col.classList.add('miss');
          col.appendChild(el('div', 'p-delta ' + (d > 0 ? 'plus' : d < 0 ? 'minus' : 'zero'), BS.formatDelta(d)));
        } else {
          var line = el('div', 'p-payout');
          if (bet.choice !== null && bet.choice !== undefined && Number.isInteger(amt) && amt >= 0) {
            line.textContent = '当たり→' + BS.formatNumber(BS.payout(amt, s.odds[g][bet.choice]));
          } else {
            line.innerHTML = '&nbsp;';
          }
          col.appendChild(line);
        }
      }
      wrap.appendChild(col);
    }
    return { node: wrap, balances: balanceNodes };
  }

  // ---------- 最終結果 ----------

  function finalView(st) {
    var wrap = el('main', 'final');
    var init = st.settings.initialBalance;
    BS.ranking(st.balances).forEach(function (it) {
      var p = st.settings.players[it.player];
      var row = el('div', 'f-row rank-' + it.rank);
      row.style.setProperty('--pc', p.color);
      var d = it.balance - init;
      var balBox = el('div', 'f-balance-box');
      balBox.appendChild(el('div', 'f-balance', BS.formatNumber(it.balance)));
      append(row, [
        el('div', 'f-rank', it.rank + '位'),
        el('div', 'f-name', p.name),
        balBox,
        el('div', 'f-delta ' + (d > 0 ? 'plus' : d < 0 ? 'minus' : 'zero'), BS.formatDelta(d))
      ]);
      wrap.appendChild(row);
    });
    return wrap;
  }

  // ---------- 描画 ----------

  function animateBalances(items) {
    if (animFrame) cancelAnimationFrame(animFrame);
    var start = performance.now();
    function step(now) {
      var t = Math.min(1, (now - start) / ANIM_MS);
      var e = 1 - Math.pow(1 - t, 3);
      items.forEach(function (it) {
        it.node.textContent = BS.formatNumber(it.from + (it.to - it.from) * e);
        fitText(it.node);
      });
      animFrame = t < 1 ? requestAnimationFrame(step) : null;
    }
    animFrame = requestAnimationFrame(step);
  }

  function render() {
    state = BS.load();
    lastUpdatedAt = state.updatedAt;
    if (animFrame) { cancelAnimationFrame(animFrame); animFrame = null; }

    // 締切 → 結果 に切り替わった瞬間だけカウントアップ演出
    var animate = state.phase === 'result' && lastRendered &&
      lastRendered.phase === 'locked' && lastRendered.game === state.currentGame;

    app.innerHTML = '';
    app.appendChild(header(state));
    var cols = null;
    if (state.phase === 'finished') app.appendChild(finalView(state));
    else {
      cols = columns(state, animate);
      app.appendChild(cols.node);
    }
    document.body.className = 'phase-' + state.phase + (document.body.classList.contains('hide-cursor') ? ' hide-cursor' : '');

    refit();
    if (animate && cols) animateBalances(cols.balances);
    lastRendered = { phase: state.phase, game: state.currentGame };
  }

  function refit() {
    document.querySelectorAll('.p-balance, .f-balance').forEach(fitText);
  }

  // ---------- 同期 ----------

  window.addEventListener('storage', function (e) {
    if (e.key === BS.STATE_KEY || e.key === null) render();
  });
  // 保険：1秒ごとに updatedAt を確認
  setInterval(function () {
    var u = BS.readUpdatedAt();
    if (u !== lastUpdatedAt) render();
  }, 1000);

  window.addEventListener('resize', refit);

  // ---------- 全画面・カーソル ----------

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
  }
  document.addEventListener('click', toggleFullscreen);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  });

  var hint = document.getElementById('fsHint');
  var cursorTimer = null;
  function wake() {
    document.body.classList.remove('hide-cursor');
    hint.classList.toggle('show', !document.fullscreenElement);
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(function () {
      document.body.classList.add('hide-cursor');
      hint.classList.remove('show');
    }, 3000);
  }
  document.addEventListener('mousemove', wake);
  document.addEventListener('fullscreenchange', function () { wake(); setTimeout(refit, 100); });

  render();
  wake();
})();
