/* input.js — 入力画面（進行役用） */
(function () {
  'use strict';

  var BS = window.BetState;
  var P = BS.NUM_PLAYERS, G = BS.NUM_GAMES, C = BS.NUM_CHOICES;
  var PHASE_LABEL = { setup: '設定中', betting: '受付中', locked: '締切', result: '結果', finished: '最終結果' };

  var state = BS.load();
  var currentTab = state.phase === 'setup' ? 'setup' : 'play';
  var pendingWinner = null;   // 締切中に選んだ当たり（確定前。保存しない）
  var playKey = null;         // 進行タブを組み直す必要があるかの判定用

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function isFocused(node) { return document.activeElement === node; }
  function setVal(input, v) { if (!isFocused(input) && input.value !== String(v)) input.value = v; }
  function unit() { return state.settings.unit || ''; }

  // 操作を実行して画面を更新（例外は alert）
  function act(fn) {
    try {
      state = fn(BS.load());
    } catch (e) {
      alert(e.message);
      state = BS.load();
    }
    render();
  }

  // ================= 共通トップバー =================

  function renderTopbar() {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.dataset.tab === currentTab);
    });
    $('tab-setup').hidden = currentTab !== 'setup';
    $('tab-play').hidden = currentTab !== 'play';
    var label = BS.undoLabel();
    $('btnUndo').disabled = !label;
    $('btnUndo').title = label ? '「' + label + '」を取り消す' : '取り消せる操作はありません';
  }

  // ================= 設定タブ =================

  var setupInputs = null;

  function buildSetup() {
    var ps = $('playerSettings');
    var names = [], colors = [], choiceInputs = [], odds = [];
    for (var i = 0; i < P; i++) {
      var n = el('input', { type: 'text', 'aria-label': 'プレイヤー' + (i + 1) + 'の名前', oninput: onSettingsInput });
      var c = el('input', { type: 'color', 'aria-label': 'プレイヤー' + (i + 1) + 'の色', oninput: onSettingsInput });
      names.push(n); colors.push(c);
      ps.appendChild(el('div', { class: 'player-setting' }, [el('span', { class: 'idx', text: String(i + 1) }), c, n]));
    }
    var cs = $('choiceSettings');
    for (var k = 0; k < C; k++) {
      var ci = el('input', { type: 'text', class: 'choice-name', oninput: onSettingsInput });
      ci.style.borderColor = BS.CHOICE_COLORS[k];
      choiceInputs.push(ci);
      cs.appendChild(ci);
    }
    var table = $('oddsTable');
    var head = el('tr', null, [el('th')]);
    var headCells = [];
    for (k = 0; k < C; k++) {
      var th = el('th');
      th.style.color = BS.CHOICE_COLORS[k];
      headCells.push(th);
      head.appendChild(th);
    }
    table.appendChild(el('thead', null, [head]));
    var tbody = el('tbody');
    for (var g = 0; g < G; g++) {
      var row = el('tr', null, [el('th', { text: 'Game ' + (g + 1) })]);
      odds.push([]);
      for (k = 0; k < C; k++) {
        var oi = el('input', { type: 'number', min: '0', step: '0.1', class: 'odds-input', oninput: onSettingsInput });
        odds[g].push(oi);
        row.appendChild(el('td', null, [oi]));
      }
      tbody.appendChild(row);
    }
    table.appendChild(tbody);
    $('initialBalance').addEventListener('input', onSettingsInput);
    $('unit').addEventListener('input', onSettingsInput);
    setupInputs = { names: names, colors: colors, choices: choiceInputs, odds: odds, headCells: headCells };
  }

  function parseNum(v) {
    if (v === '' || v === null) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function readSettingsForm() {
    return {
      unit: $('unit').value,
      initialBalance: parseNum($('initialBalance').value),
      players: setupInputs.names.map(function (n, i) {
        return { name: n.value, color: setupInputs.colors[i].value };
      }),
      choices: setupInputs.choices.map(function (c) { return c.value; }),
      odds: setupInputs.odds.map(function (row) {
        return row.map(function (o) { return parseNum(o.value); });
      })
    };
  }

  function onSettingsInput() {
    if (state.phase !== 'setup') return;
    var s = readSettingsForm();
    act(function (st) { return BS.updateSettings(st, s); });
  }

  function renderSetup() {
    var s = state.settings;
    var locked = state.phase !== 'setup';
    $('setupLockedNote').hidden = !locked;
    setVal($('initialBalance'), s.initialBalance === null ? '' : s.initialBalance);
    setVal($('unit'), s.unit);
    for (var i = 0; i < P; i++) {
      setVal(setupInputs.names[i], s.players[i].name);
      setVal(setupInputs.colors[i], s.players[i].color);
    }
    for (var k = 0; k < C; k++) {
      setVal(setupInputs.choices[k], s.choices[k]);
      setupInputs.headCells[k].textContent = s.choices[k] || '?';
    }
    for (var g = 0; g < G; g++) for (k = 0; k < C; k++) {
      var v = s.odds[g][k];
      setVal(setupInputs.odds[g][k], v === null ? '' : v);
      setupInputs.odds[g][k].classList.toggle('invalid', !BS.isValidOdds(v));
    }
    document.querySelectorAll('#tab-setup input').forEach(function (inp) {
      if (inp.id !== 'importFile') inp.disabled = locked;
    });
    $('btnStart').disabled = locked;
    $('importLabel').classList.toggle('disabled', locked);
    $('importFile').disabled = locked;

    var errs = locked ? [] : BS.validateSettings(s);
    $('setupErrors').innerHTML = '';
    errs.forEach(function (m) { $('setupErrors').appendChild(el('div', { text: '⚠ ' + m })); });
    if (!locked) $('btnStart').disabled = errs.length > 0;
  }

  function exportSettings() {
    var data = { type: 'betMonitor.settings', version: 1, settings: state.settings };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = el('a', { href: URL.createObjectURL(blob), download: 'bet-monitor-settings.json' });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function importSettings(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var raw;
      try { raw = JSON.parse(reader.result); } catch (e) { alert('JSONとして読み込めませんでした'); return; }
      var s = BS.normalizeSettings(raw);
      var errs = BS.validateSettings(s);
      if (errs.length) { alert('設定に問題があります：\n' + errs.join('\n')); return; }
      act(function (st) { return BS.updateSettings(st, s); });
    };
    reader.readAsText(file);
  }

  // ================= 進行タブ =================

  var rows = [];      // プレイヤー行の要素参照
  var ctl = {};       // 下部操作ボタンの要素参照

  function buildPlay() {
    var container = $('playerRows');
    container.innerHTML = '';
    rows = [];
    ctl = {};
    var controls = $('controls');
    controls.innerHTML = '';
    var phase = state.phase;

    if (phase === 'setup') {
      container.appendChild(el('p', { class: 'note', text: '「設定」タブでゲームを開始してください。' }));
      return;
    }
    if (phase === 'finished') {
      buildFinished(container);
      return;
    }

    for (var i = 0; i < P; i++) container.appendChild(buildRow(i));

    if (phase === 'betting') {
      ctl.lock = el('button', { type: 'button', class: 'btn btn-primary btn-lg', text: '締切',
        onclick: function () { act(BS.lock); } });
      ctl.errors = el('div', { class: 'errors inline' });
      controls.appendChild(ctl.lock);
      controls.appendChild(ctl.errors);
    } else if (phase === 'locked') {
      pendingWinner = null;
      controls.appendChild(el('button', { type: 'button', class: 'btn btn-lg', text: '締切解除',
        onclick: function () { act(BS.unlock); } }));
      controls.appendChild(el('span', { class: 'ctl-label', text: '当たり：' }));
      ctl.winners = [];
      for (var k = 0; k < C; k++) {
        (function (k) {
          var b = el('button', { type: 'button', class: 'choice-btn winner-btn',
            onclick: function () { pendingWinner = k; updatePlay(); } });
          b.style.setProperty('--cc', BS.CHOICE_COLORS[k]);
          ctl.winners.push(b);
          controls.appendChild(b);
        })(k);
      }
      ctl.settle = el('button', { type: 'button', class: 'btn btn-primary btn-lg', text: '結果を確定',
        onclick: function () {
          var w = pendingWinner;
          act(function (st) { return BS.settle(st, w); });
        } });
      controls.appendChild(ctl.settle);
    } else if (phase === 'result') {
      var last = state.currentGame >= G - 1;
      controls.appendChild(el('button', { type: 'button', class: 'btn btn-primary btn-lg',
        text: last ? '最終結果へ' : '次のゲームへ', onclick: function () { act(BS.nextGame); } }));
    }
  }

  function buildRow(i) {
    var r = {};
    r.root = el('div', { class: 'prow' });
    r.swatch = el('span', { class: 'swatch' });
    r.name = el('div', { class: 'pname' });
    r.balance = el('div', { class: 'pbal' });
    r.root.appendChild(el('div', { class: 'pinfo' }, [r.swatch, el('div', null, [r.name, r.balance])]));

    r.choices = [];
    var cwrap = el('div', { class: 'choice-btns' });
    for (var k = 0; k < C; k++) {
      (function (k) {
        var b = el('button', { type: 'button', class: 'choice-btn',
          onclick: function () { act(function (st) { return BS.setBetChoice(st, i, k); }); } });
        b.style.setProperty('--cc', BS.CHOICE_COLORS[k]);
        r.choices.push(b);
        cwrap.appendChild(b);
      })(k);
    }
    r.root.appendChild(cwrap);

    r.amount = el('input', { type: 'number', min: '0', step: '1', class: 'amount-input', inputmode: 'numeric',
      oninput: function () {
        var v = parseNum(r.amount.value);
        act(function (st) { return BS.setBetAmount(st, i, v); });
      } });
    function adder(label, fn) {
      return el('button', { type: 'button', class: 'btn btn-sm', text: label, onclick: function () {
        act(function (st) {
          var cur = st.bets[i].amount;
          return BS.setBetAmount(st, i, fn(cur === null ? 0 : cur, st.balances[i]));
        });
      } });
    }
    r.adders = [
      adder('+10', function (c, bal) { return Math.min(c + 10, bal); }),
      adder('+50', function (c, bal) { return Math.min(c + 50, bal); }),
      adder('+100', function (c, bal) { return Math.min(c + 100, bal); }),
      adder('全額', function (c, bal) { return bal; }),
      adder('クリア', function () { return null; })
    ];
    r.unit = el('span', { class: 'unit' });
    r.root.appendChild(el('div', { class: 'amount' }, [
      el('div', { class: 'amount-line' }, [r.amount, r.unit]),
      el('div', { class: 'adders' }, r.adders)
    ]));

    r.info = el('div', { class: 'pinfo2' });
    r.root.appendChild(r.info);
    rows.push(r);
    return r.root;
  }

  function buildFinished(container) {
    var rank = BS.ranking(state.balances);
    var init = state.settings.initialBalance;
    var table = el('table', { class: 'final-table' });
    table.appendChild(el('tr', null, [el('th', { text: '順位' }), el('th', { text: 'プレイヤー' }),
      el('th', { text: '最終持ち金' }), el('th', { text: '初期からの増減' })]));
    rank.forEach(function (it) {
      var p = state.settings.players[it.player];
      var d = it.balance - init;
      var nameCell = el('td', null, [el('span', { class: 'swatch' }), document.createTextNode(p.name)]);
      nameCell.firstChild.style.background = p.color;
      table.appendChild(el('tr', null, [
        el('td', { text: it.rank + '位' }), nameCell,
        el('td', { class: 'num', text: BS.formatNumber(it.balance) + ' ' + unit() }),
        el('td', { class: 'num ' + (d > 0 ? 'plus' : d < 0 ? 'minus' : ''), text: BS.formatDelta(d) })
      ]));
    });
    container.appendChild(table);
    container.appendChild(el('p', { class: 'note', text: '全ゲーム終了。新しく始めるには「全リセット」してください（設定は事前にJSON書き出しで保存できます）。' }));
  }

  function updatePlay() {
    var s = state.settings, g = state.currentGame, phase = state.phase;
    $('gameNo').textContent = phase === 'setup' ? '開始前' : phase === 'finished' ? '全ゲーム終了' : 'Game ' + (g + 1) + ' / ' + G;
    var pb = $('phaseBadge');
    pb.textContent = PHASE_LABEL[phase];
    pb.className = 'phase-badge phase-' + phase;

    var ol = $('oddsList');
    ol.innerHTML = '';
    var last = BS.lastResult(state);
    if (phase !== 'setup' && phase !== 'finished') {
      for (var k = 0; k < C; k++) {
        var item = el('span', { class: 'odds-item', text: s.choices[k] + ' ' + BS.formatOdds(s.odds[g][k]) });
        item.style.setProperty('--cc', BS.CHOICE_COLORS[k]);
        if (phase === 'result' && last) item.classList.add(last.winner === k ? 'win' : 'dim');
        ol.appendChild(item);
      }
    }
    if (phase === 'setup' || phase === 'finished') return;

    var errs = phase === 'betting' ? BS.validateBets(state) : [];
    var badPlayers = {};
    errs.forEach(function (e) { badPlayers[e.player] = true; });

    rows.forEach(function (r, i) {
      var p = s.players[i], bet = state.bets[i], bal = state.balances[i];
      var editable = phase === 'betting';
      r.swatch.style.background = p.color;
      r.name.textContent = p.name;
      r.root.classList.toggle('invalid', !!badPlayers[i]);
      r.root.classList.toggle('broke', bal === 0 && phase !== 'result');

      r.choices.forEach(function (b, k) {
        b.textContent = s.choices[k];
        b.classList.toggle('selected', bet.choice === k);
        b.disabled = !editable;
      });

      var zero = (phase === 'result' && last ? last.balancesBefore[i] : bal) === 0;
      setVal(r.amount, bet.amount === null ? '' : bet.amount);
      r.amount.disabled = !editable || zero;
      r.adders.forEach(function (b) { b.disabled = !editable || zero; });
      r.unit.textContent = unit();

      r.info.innerHTML = '';
      if (phase === 'result' && last) {
        var before = last.balancesBefore[i], after = last.balancesAfter[i], d = after - before;
        var hit = last.bets[i].choice === last.winner;
        r.root.classList.toggle('hit', hit);
        r.balance.textContent = '持ち金 ' + BS.formatNumber(after) + ' ' + unit();
        r.info.appendChild(el('div', { class: 'result-line ' + (hit ? 'plus' : 'minus'), text: hit ? '当たり' : '外れ' }));
        r.info.appendChild(el('div', { class: 'delta ' + (d > 0 ? 'plus' : d < 0 ? 'minus' : ''), text: BS.formatDelta(d) }));
        r.info.appendChild(el('div', { class: 'small', text: BS.formatNumber(before) + ' → ' + BS.formatNumber(after) }));
      } else {
        r.root.classList.remove('hit');
        r.balance.textContent = '持ち金 ' + BS.formatNumber(bal) + ' ' + unit();
        if (bet.choice !== null && Number.isInteger(bet.amount) && bet.amount >= 0) {
          var odds = s.odds[g][bet.choice];
          r.info.appendChild(el('div', { class: 'small', text: '当たった場合の払い戻し' }));
          r.info.appendChild(el('div', { class: 'payout', text: BS.formatNumber(BS.payout(bet.amount, odds)) + ' ' + unit() }));
          r.info.appendChild(el('div', { class: 'small', text: s.choices[bet.choice] + ' ' + BS.formatOdds(odds) }));
        } else {
          r.info.appendChild(el('div', { class: 'small muted', text: '払い戻し：—' }));
        }
      }
    });

    if (phase === 'betting') {
      ctl.lock.disabled = errs.length > 0;
      ctl.errors.innerHTML = '';
      errs.forEach(function (e) { ctl.errors.appendChild(el('div', { text: '⚠ ' + e.message })); });
    } else if (phase === 'locked') {
      ctl.winners.forEach(function (b, k) {
        b.textContent = s.choices[k];
        b.classList.toggle('selected', pendingWinner === k);
      });
      ctl.settle.disabled = pendingWinner === null;
      ctl.settle.textContent = pendingWinner === null ? '結果を確定' : '結果を確定（' + s.choices[pendingWinner] + ' が当たり）';
    }
  }

  function renderPlay() {
    var key = state.phase + ':' + state.currentGame + ':' + state.history.length;
    if (key !== playKey) {
      playKey = key;
      buildPlay();
    }
    updatePlay();
  }

  // ================= 全体 =================

  function render() {
    renderTopbar();
    renderSetup();
    renderPlay();
  }

  function init() {
    buildSetup();

    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { currentTab = t.dataset.tab; render(); });
    });
    $('btnUndo').addEventListener('click', function () {
      var label = BS.undoLabel();
      if (!label) return;
      if (!confirm('「' + label + '」の前の状態に戻しますか？')) return;
      var before = state.phase;
      state = BS.undo() || BS.load();
      if (state.phase === 'setup' && before !== 'setup') currentTab = 'setup';
      playKey = null;
      render();
    });
    $('btnOpenDisplay').addEventListener('click', function () {
      var w = window.open('display.html', 'betMonitorDisplay', 'width=1280,height=720');
      if (w) w.focus();
    });
    $('btnReset').addEventListener('click', function () {
      if (!confirm('すべての進行状況と設定を初期化します。よろしいですか？\n（取り消しはできません）')) return;
      state = BS.reset();
      currentTab = 'setup';
      playKey = null;
      render();
    });
    $('btnStart').addEventListener('click', function () {
      act(BS.startGame);
      if (state.phase === 'betting') { currentTab = 'play'; render(); }
    });
    $('btnExport').addEventListener('click', exportSettings);
    $('importFile').addEventListener('change', function (e) {
      if (e.target.files[0]) importSettings(e.target.files[0]);
      e.target.value = '';
    });

    // 別ウィンドウ（入力画面を2つ開いた場合など）の変更にも追従
    window.addEventListener('storage', function (e) {
      if (e.key === BS.STATE_KEY || e.key === BS.UNDO_KEY || e.key === null) {
        state = BS.load();
        render();
      }
    });

    render();
  }

  init();
})();
