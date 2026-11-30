/*
 * state.js — 状態の読み書き・精算計算・Undo（入力画面・表示画面で共有）
 * 通常の <script src> で読み込み、window.BetState として公開する。
 */
(function () {
  'use strict';

  var NUM_PLAYERS = 4;
  var NUM_GAMES = 4;
  var NUM_CHOICES = 4;
  var STATE_KEY = 'betMonitor.state';
  var UNDO_KEY = 'betMonitor.undo';
  var UNDO_LIMIT = 20;
  var VERSION = 1;

  var DEFAULT_PLAYER_COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f'];
  // 選択肢 A〜D の固定色（プレイヤー色と混同しにくい色）
  var CHOICE_COLORS = ['#ff8c1a', '#a66bff', '#19c7b0', '#ff4fa3'];

  function range(n, fn) {
    var a = [];
    for (var i = 0; i < n; i++) a.push(fn(i));
    return a;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function defaultSettings() {
    return {
      unit: 'チップ',
      initialBalance: 1000,
      players: range(NUM_PLAYERS, function (i) {
        return { name: 'Player ' + (i + 1), color: DEFAULT_PLAYER_COLORS[i] };
      }),
      choices: ['A', 'B', 'C', 'D'].slice(0, NUM_CHOICES),
      odds: range(NUM_GAMES, function () {
        return range(NUM_CHOICES, function () { return 2.0; });
      })
    };
  }

  function emptyBets(balances) {
    return range(NUM_PLAYERS, function (i) {
      // 持ち金 0 のプレイヤーは賭け金 0 固定
      return { choice: null, amount: balances && balances[i] === 0 ? 0 : null };
    });
  }

  function defaultState() {
    var s = defaultSettings();
    var balances = range(NUM_PLAYERS, function () { return s.initialBalance; });
    return {
      version: VERSION,
      updatedAt: Date.now(),
      settings: s,
      phase: 'setup',
      currentGame: 0,
      balances: balances,
      bets: emptyBets(balances),
      history: []
    };
  }

  // ---------- 計算 ----------

  /** 当たった場合の払い戻し額（賭け金 × オッズ、小数点以下切り捨て） */
  function payout(amount, odds) {
    if (!isFinite(amount) || !isFinite(odds) || amount <= 0) return 0;
    // 浮動小数誤差（例 0.29*100=28.999…）対策に微小値を足してから切り捨て
    return Math.floor(amount * odds + 1e-9);
  }

  /** 精算：1人分の新しい持ち金 */
  function settleOne(balance, bet, winner, odds) {
    if (bet.choice === winner) return balance - bet.amount + payout(bet.amount, odds);
    return balance - bet.amount;
  }

  function oddsFor(state, game, choice) {
    return state.settings.odds[game][choice];
  }

  function isValidOdds(v) {
    return typeof v === 'number' && isFinite(v) && v > 0;
  }

  /** 締切可否チェック。問題のあるプレイヤーごとのメッセージ配列を返す */
  function validateBets(state) {
    var errors = [];
    for (var i = 0; i < NUM_PLAYERS; i++) {
      var name = state.settings.players[i].name || ('Player ' + (i + 1));
      var bet = state.bets[i];
      var bal = state.balances[i];
      if (bet.choice === null || bet.choice === undefined) {
        errors.push({ player: i, message: name + ' の賭け先が未選択' });
      }
      if (bal === 0) {
        if (bet.amount !== 0) errors.push({ player: i, message: name + ' の賭け金は 0 固定です' });
        continue;
      }
      if (bet.amount === null || bet.amount === undefined || bet.amount === '') {
        errors.push({ player: i, message: name + ' の賭け金が未入力' });
      } else if (!Number.isInteger(bet.amount) || bet.amount < 1) {
        errors.push({ player: i, message: name + ' の賭け金は 1 以上の整数にしてください' });
      } else if (bet.amount > bal) {
        errors.push({ player: i, message: name + ' の賭け金が持ち金を超えています' });
      }
    }
    return errors;
  }

  /** 設定のチェック。エラーメッセージ配列を返す */
  function validateSettings(s) {
    var errors = [];
    if (!s || typeof s !== 'object') return ['設定が不正です'];
    if (!Number.isInteger(s.initialBalance) || s.initialBalance < 1) {
      errors.push('初期持ち金は 1 以上の整数にしてください');
    }
    if (!Array.isArray(s.players) || s.players.length !== NUM_PLAYERS) {
      errors.push('プレイヤーは ' + NUM_PLAYERS + ' 人分必要です');
    } else {
      s.players.forEach(function (p, i) {
        if (!p || typeof p.name !== 'string' || !p.name.trim()) errors.push('Player ' + (i + 1) + ' の名前が空です');
        if (!p || !/^#[0-9a-fA-F]{6}$/.test(p.color || '')) errors.push('Player ' + (i + 1) + ' の色が不正です');
      });
    }
    if (!Array.isArray(s.choices) || s.choices.length !== NUM_CHOICES) {
      errors.push('選択肢は ' + NUM_CHOICES + ' 個必要です');
    } else {
      s.choices.forEach(function (c, i) {
        if (typeof c !== 'string' || !c.trim()) errors.push('選択肢 ' + (i + 1) + ' の名前が空です');
      });
    }
    if (!Array.isArray(s.odds) || s.odds.length !== NUM_GAMES) {
      errors.push('オッズ表は ' + NUM_GAMES + ' ゲーム分必要です');
    } else {
      s.odds.forEach(function (row, g) {
        if (!Array.isArray(row) || row.length !== NUM_CHOICES) {
          errors.push('Game ' + (g + 1) + ' のオッズが不足しています');
          return;
        }
        row.forEach(function (v, c) {
          if (!isValidOdds(v)) {
            var label = (s.choices && s.choices[c]) || String.fromCharCode(65 + c);
            errors.push('Game ' + (g + 1) + ' / ' + label + ' のオッズは 0 より大きい数値にしてください');
          }
        });
      });
    }
    if (typeof s.unit !== 'string') errors.push('単位表記が不正です');
    return errors;
  }

  /** 読み込んだ設定JSONを正規化（足りない項目は既定値で補う） */
  function normalizeSettings(raw) {
    var d = defaultSettings();
    if (raw && raw.settings) raw = raw.settings; // 書き出し形式 {type, settings} も受け付ける
    if (!raw || typeof raw !== 'object') return d;
    var s = {
      unit: typeof raw.unit === 'string' ? raw.unit : d.unit,
      initialBalance: raw.initialBalance !== undefined ? Number(raw.initialBalance) : d.initialBalance,
      players: range(NUM_PLAYERS, function (i) {
        var p = (raw.players && raw.players[i]) || {};
        return {
          name: typeof p.name === 'string' ? p.name : d.players[i].name,
          color: typeof p.color === 'string' ? p.color : d.players[i].color
        };
      }),
      choices: range(NUM_CHOICES, function (i) {
        var c = raw.choices && raw.choices[i];
        return typeof c === 'string' ? c : d.choices[i];
      }),
      odds: range(NUM_GAMES, function (g) {
        return range(NUM_CHOICES, function (c) {
          var v = raw.odds && raw.odds[g] && raw.odds[g][c];
          return v === undefined || v === null ? d.odds[g][c] : Number(v);
        });
      })
    };
    return s;
  }

  // ---------- 永続化 ----------

  function load() {
    try {
      var txt = localStorage.getItem(STATE_KEY);
      if (!txt) return defaultState();
      var st = JSON.parse(txt);
      if (!st || st.version !== VERSION || !st.settings || !Array.isArray(st.balances)) return defaultState();
      return st;
    } catch (e) {
      return defaultState();
    }
  }

  function readUpdatedAt() {
    try {
      var txt = localStorage.getItem(STATE_KEY);
      if (!txt) return null;
      return JSON.parse(txt).updatedAt;
    } catch (e) {
      return null;
    }
  }

  function save(state) {
    var prev = readUpdatedAt() || 0;
    state.updatedAt = Math.max(Date.now(), prev + 1); // 必ず値が変わるようにする
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    return state;
  }

  function loadUndo() {
    try {
      var a = JSON.parse(localStorage.getItem(UNDO_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) {
      return [];
    }
  }

  function saveUndo(stack) {
    localStorage.setItem(UNDO_KEY, JSON.stringify(stack.slice(-UNDO_LIMIT)));
  }

  function pushUndo(state, label) {
    var stack = loadUndo();
    stack.push({ label: label, state: clone(state) });
    saveUndo(stack);
  }

  function canUndo() {
    return loadUndo().length > 0;
  }

  function undoLabel() {
    var stack = loadUndo();
    return stack.length ? stack[stack.length - 1].label : null;
  }

  // ---------- 操作（すべて新しい state を保存して返す） ----------

  function updateSettings(state, settings) {
    if (state.phase !== 'setup') throw new Error('ゲーム開始後は設定を変更できません');
    state.settings = settings;
    var b = Number.isInteger(settings.initialBalance) && settings.initialBalance > 0 ? settings.initialBalance : 0;
    state.balances = range(NUM_PLAYERS, function () { return b; });
    return save(state);
  }

  function startGame(state) {
    if (state.phase !== 'setup') throw new Error('すでに開始しています');
    var errs = validateSettings(state.settings);
    if (errs.length) throw new Error(errs.join('\n'));
    pushUndo(state, 'ゲーム開始');
    state.phase = 'betting';
    state.currentGame = 0;
    state.balances = range(NUM_PLAYERS, function () { return state.settings.initialBalance; });
    state.bets = emptyBets(state.balances);
    state.history = [];
    return save(state);
  }

  function setBetChoice(state, player, choice) {
    if (state.phase !== 'betting') return state;
    state.bets[player].choice = choice;
    return save(state);
  }

  /** 賭け金をセット。value は数値 / null（空） */
  function setBetAmount(state, player, value) {
    if (state.phase !== 'betting') return state;
    if (state.balances[player] === 0) value = 0;
    state.bets[player].amount = (value === null || value === '' || !isFinite(value)) ? null : Number(value);
    return save(state);
  }

  function lock(state) {
    if (state.phase !== 'betting') return state;
    var errs = validateBets(state);
    if (errs.length) throw new Error(errs.map(function (e) { return e.message; }).join('\n'));
    pushUndo(state, '締切');
    state.phase = 'locked';
    return save(state);
  }

  function unlock(state) {
    if (state.phase !== 'locked') return state;
    pushUndo(state, '締切解除');
    state.phase = 'betting';
    return save(state);
  }

  /** 結果を確定して精算する */
  function settle(state, winner) {
    if (state.phase !== 'locked') return state;
    if (!(winner >= 0 && winner < NUM_CHOICES)) throw new Error('当たりの選択肢を選んでください');
    pushUndo(state, '結果確定');
    var g = state.currentGame;
    var before = state.balances.slice();
    var after = before.map(function (bal, i) {
      return settleOne(bal, state.bets[i], winner, oddsFor(state, g, state.bets[i].choice));
    });
    state.history.push({
      game: g,
      winner: winner,
      balancesBefore: before,
      bets: clone(state.bets),
      balancesAfter: after
    });
    state.balances = after;
    state.phase = 'result';
    return save(state);
  }

  function nextGame(state) {
    if (state.phase !== 'result') return state;
    if (state.currentGame >= NUM_GAMES - 1) {
      pushUndo(state, '最終結果へ');
      state.phase = 'finished';
    } else {
      pushUndo(state, '次のゲームへ');
      state.currentGame += 1;
      state.bets = emptyBets(state.balances);
      state.phase = 'betting';
    }
    return save(state);
  }

  function undo() {
    var stack = loadUndo();
    if (!stack.length) return null;
    var entry = stack.pop();
    saveUndo(stack);
    return save(entry.state);
  }

  function reset() {
    localStorage.removeItem(UNDO_KEY);
    var st = defaultState();
    return save(st);
  }

  /** 直近の精算記録 */
  function lastResult(state) {
    var h = state.history;
    return h.length ? h[h.length - 1] : null;
  }

  /** 順位（同額は同順位）。[{player, balance, rank}] を順位順で返す */
  function ranking(balances) {
    var list = balances.map(function (b, i) { return { player: i, balance: b }; });
    list.sort(function (a, b) { return b.balance - a.balance || a.player - b.player; });
    list.forEach(function (item, idx) {
      item.rank = idx > 0 && list[idx - 1].balance === item.balance ? list[idx - 1].rank : idx + 1;
    });
    return list;
  }

  // ---------- 表示用ユーティリティ ----------

  function formatNumber(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return Math.round(n).toLocaleString('en-US');
  }

  function formatOdds(v) {
    if (!isFinite(v)) return '?';
    return '×' + String(Math.round(v * 100) / 100);
  }

  function formatDelta(d) {
    if (d > 0) return '+' + formatNumber(d);
    if (d < 0) return '−' + formatNumber(-d);
    return '±0';
  }

  window.BetState = {
    NUM_PLAYERS: NUM_PLAYERS,
    NUM_GAMES: NUM_GAMES,
    NUM_CHOICES: NUM_CHOICES,
    STATE_KEY: STATE_KEY,
    UNDO_KEY: UNDO_KEY,
    CHOICE_COLORS: CHOICE_COLORS,
    defaultSettings: defaultSettings,
    defaultState: defaultState,
    payout: payout,
    settleOne: settleOne,
    oddsFor: oddsFor,
    isValidOdds: isValidOdds,
    validateBets: validateBets,
    validateSettings: validateSettings,
    normalizeSettings: normalizeSettings,
    load: load,
    save: save,
    readUpdatedAt: readUpdatedAt,
    canUndo: canUndo,
    undoLabel: undoLabel,
    updateSettings: updateSettings,
    startGame: startGame,
    setBetChoice: setBetChoice,
    setBetAmount: setBetAmount,
    lock: lock,
    unlock: unlock,
    settle: settle,
    nextGame: nextGame,
    undo: undo,
    reset: reset,
    lastResult: lastResult,
    ranking: ranking,
    formatNumber: formatNumber,
    formatOdds: formatOdds,
    formatDelta: formatDelta,
    clone: clone
  };
})();
