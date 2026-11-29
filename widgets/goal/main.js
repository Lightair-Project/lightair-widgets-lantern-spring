// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Lantern Spring: palette, theme variables, twelve original zodiac emblems, and helpers.
var LS = (function () {
  var root = document.documentElement;
  var PALETTES = {
    classic: [[143, 15, 26], '#f5c04a'],
    imperial: [[106, 10, 18], '#ffd36e'],
    blossom: [[125, 21, 56], '#f7c873']
  };
  var NAMES = ['#1f5f8b', '#8a4b00', '#a1244f', '#2b6a3a', '#a50f19', '#5b2a86', '#006c6c'];

  // Common Lunar New Year greeting and zodiac glyphs so the CJK font subsets cover them cleanly:
  // 福 新年快乐 恭贺新禧 恭喜发财 万事如意 新春大吉大利 身体健康 年年有余 春 吉祥禄寿喜财 平安顺遂
  // 鼠牛虎兔龙蛇马羊猴鸡狗猪 新年快樂 恭喜發財 萬事如意 龍馬雞豬 賀樂歲

  function rgb(hex) {
    var h = String(hex || '#f5c04a').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) return [245, 192, 74];
    return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)];
  }

  function theme(f) {
    f = f || {};
    var pal = f.palette || 'classic';
    var pr = PALETTES[pal] || PALETTES.classic;
    var gold = pal === 'custom' ? (f.accent || '#f5c04a') : pr[1];
    var gr = rgb(gold);
    var p = pr[0];
    var op = (f.plateOpacity == null ? 92 : +f.plateOpacity) / 100;
    var ts = (f.textSize == null ? 100 : +f.textSize) / 100;
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--gold', gold);
    set('--gold-50', 'rgba(' + gr[0] + ',' + gr[1] + ',' + gr[2] + ',.5)');
    set('--gold-35', 'rgba(' + gr[0] + ',' + gr[1] + ',' + gr[2] + ',.35)');
    set('--pls', 'rgb(' + p[0] + ',' + p[1] + ',' + p[2] + ')');
    set('--pl', 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',' + op + ')');
    set('--ts', String(ts));
    set('--cream', '#fff4dc');
    set('--sub', '#f6dfb8');
    set('--ink', '#3a0a0f');
  }
  theme({});
  Kit.onFields(theme);

  var ZODIAC = {
    rat: '<ellipse cx="60" cy="68" rx="30" ry="26"/><circle cx="34" cy="38" r="15"/><circle cx="86" cy="38" r="15"/><circle cx="49" cy="64" r="3.5" fill="currentColor"/><circle cx="71" cy="64" r="3.5" fill="currentColor"/><path d="M54 79 L66 79 L60 86 Z" fill="currentColor"/><path d="M30 76 L8 70 M30 82 L8 86 M90 76 L112 70 M90 82 L112 86"/>',
    ox: '<path d="M38 46 Q60 38 82 46 L78 86 Q60 100 42 86 Z"/><path d="M38 50 Q10 50 10 24 M82 50 Q110 50 110 24"/><path d="M38 60 L22 64 M82 60 L98 64"/><circle cx="50" cy="64" r="3.5" fill="currentColor"/><circle cx="70" cy="64" r="3.5" fill="currentColor"/><ellipse cx="60" cy="86" rx="14" ry="8"/><circle cx="55" cy="86" r="2.5" fill="currentColor"/><circle cx="65" cy="86" r="2.5" fill="currentColor"/>',
    tiger: '<circle cx="60" cy="66" r="34"/><circle cx="34" cy="34" r="10"/><circle cx="86" cy="34" r="10"/><path d="M60 36 V50 M48 38 L50 50 M72 38 L70 50"/><circle cx="48" cy="64" r="3.5" fill="currentColor"/><circle cx="72" cy="64" r="3.5" fill="currentColor"/><path d="M54 76 L66 76 L60 83 Z" fill="currentColor"/><path d="M60 83 V88 M60 88 Q52 94 46 88 M60 88 Q68 94 74 88"/><path d="M28 70 L14 66 M28 78 L14 82 M92 70 L106 66 M92 78 L106 82"/>',
    rabbit: '<ellipse cx="45" cy="32" rx="9" ry="24"/><ellipse cx="75" cy="32" rx="9" ry="24"/><circle cx="60" cy="82" r="27"/><circle cx="50" cy="78" r="3.5" fill="currentColor"/><circle cx="70" cy="78" r="3.5" fill="currentColor"/><path d="M56 88 L64 88 L60 92 Z" fill="currentColor"/><path d="M60 92 V96 M60 96 Q54 101 50 97 M60 96 Q66 101 70 97"/>',
    dragon: '<ellipse cx="60" cy="72" rx="26" ry="24"/><path d="M44 54 Q36 32 20 26 M76 54 Q84 32 100 26"/><path d="M50 48 L60 36 L70 48"/><path d="M36 78 Q16 82 10 100 M84 78 Q104 82 110 100"/><path d="M45 64 L55 69 M75 64 L65 69" stroke-width="6"/><circle cx="55" cy="84" r="2.5" fill="currentColor"/><circle cx="65" cy="84" r="2.5" fill="currentColor"/><path d="M50 92 Q60 98 70 92"/>',
    snake: '<path d="M28 100 C8 100 8 72 38 72 L80 72 C110 72 110 44 80 44 L50 44 C36 44 36 26 54 26" stroke-width="9"/><ellipse cx="66" cy="26" rx="13" ry="10" fill="currentColor"/><path d="M79 26 L92 26 M92 26 L98 21 M92 26 L98 31" stroke-width="4"/>',
    horse: '<path d="M44 104 L40 58 Q40 32 62 24 L76 34 Q92 46 90 68 L86 104 Z"/><path d="M62 24 L56 8 L72 18"/><path d="M38 42 L24 38 M38 56 L22 56 M40 70 L24 74"/><circle cx="68" cy="48" r="3.5" fill="currentColor"/><circle cx="80" cy="88" r="3" fill="currentColor"/><circle cx="68" cy="88" r="3" fill="currentColor"/>',
    goat: '<path d="M44 50 Q60 44 76 50 L70 96 Q60 104 50 96 Z"/><path d="M44 50 Q28 48 24 32 Q22 18 36 16 Q46 16 44 26 M76 50 Q92 48 96 32 Q98 18 84 16 Q74 16 76 26"/><path d="M42 60 L22 66 L40 72 M78 60 L98 66 L80 72"/><circle cx="52" cy="66" r="3.5" fill="currentColor"/><circle cx="68" cy="66" r="3.5" fill="currentColor"/><circle cx="56" cy="88" r="2.5" fill="currentColor"/><circle cx="64" cy="88" r="2.5" fill="currentColor"/><path d="M52 100 Q60 116 68 100"/>',
    monkey: '<circle cx="24" cy="66" r="12"/><circle cx="96" cy="66" r="12"/><circle cx="60" cy="62" r="34"/><path d="M44 56 Q50 48 60 58 Q70 48 76 56 Q82 80 60 94 Q38 80 44 56 Z"/><circle cx="52" cy="64" r="3.5" fill="currentColor"/><circle cx="68" cy="64" r="3.5" fill="currentColor"/><circle cx="57" cy="78" r="2.5" fill="currentColor"/><circle cx="63" cy="78" r="2.5" fill="currentColor"/><path d="M52 86 Q60 90 68 86"/>',
    rooster: '<circle cx="48" cy="28" r="8" fill="currentColor"/><circle cx="60" cy="20" r="9" fill="currentColor"/><circle cx="72" cy="28" r="8" fill="currentColor"/><circle cx="60" cy="60" r="30"/><circle cx="48" cy="56" r="3.5" fill="currentColor"/><circle cx="72" cy="56" r="3.5" fill="currentColor"/><path d="M50 66 L70 66 L60 84 Z" fill="currentColor"/><ellipse cx="60" cy="96" rx="8" ry="11" fill="currentColor"/>',
    dog: '<circle cx="60" cy="62" r="28"/><path d="M36 46 Q14 50 16 84 Q34 84 38 66 M84 46 Q106 50 104 84 Q86 84 82 66"/><ellipse cx="60" cy="78" rx="14" ry="11"/><ellipse cx="60" cy="72" rx="6" ry="4" fill="currentColor"/><circle cx="48" cy="56" r="3.5" fill="currentColor"/><circle cx="72" cy="56" r="3.5" fill="currentColor"/><path d="M60 76 V84 M60 84 Q54 90 48 86 M60 84 Q66 90 72 86"/>',
    pig: '<circle cx="60" cy="64" r="34"/><path d="M36 40 L26 20 L50 32 M84 40 L94 20 L70 32"/><ellipse cx="60" cy="76" rx="16" ry="12"/><circle cx="54" cy="76" r="3" fill="currentColor"/><circle cx="66" cy="76" r="3" fill="currentColor"/><circle cx="46" cy="56" r="3.5" fill="currentColor"/><circle cx="74" cy="56" r="3.5" fill="currentColor"/>'
  };

  var ANIMALS = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'goat', 'monkey', 'rooster', 'dog', 'pig'];

  function zodiac(animal, size) {
    var key = ZODIAC[animal] ? animal : 'goat';
    var label = key.charAt(0).toUpperCase() + key.slice(1);
    return '<svg width="' + (size || 150) + '" height="' + (size || 150) + '" viewBox="0 0 120 120" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="' + label + '">' + ZODIAC[key] + '</svg>';
  }

  function nameColour(n) {
    var s = String(n || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }

  function months(text) {
    var m = /(\d+)\s*months?/i.exec(String(text || ''));
    return m ? m[1] + (m[1] === '1' ? ' month' : ' months') : '';
  }

  return { animals: ANIMALS, zodiac: zodiac, nameColour: nameColour, months: months };
})();

// Lantern Spring goal: ten lanterns that light up as the count nears its target. It keeps its
// own count in Lightair's storage (so it carries across streams until reset), plus "Already have".
var counted = {};
function value(e, f) {
  if (e.test && !f.countTests) return 0;
  var k = Kit.kind(e);
  if (k !== f.counts) return 0;
  return k === 'paid' || k === 'cheer' ? (e.paid ? e.paid.amount : 0) : 1;
}
function lantern(on, i) {
  var delay = (-(i % 5) * 0.7).toFixed(1);
  return '<div class="sway' + (on ? ' glow' : '') + '" style="animation-delay:' + delay + 's"><svg width="34" height="86" viewBox="0 0 34 86" aria-hidden="true">' +
    '<path d="M17 0 V12" stroke="var(--gold)" stroke-width="2.5"/><rect x="9" y="12" width="16" height="5" rx="2" fill="var(--gold)"/>' +
    '<ellipse cx="17" cy="38" rx="15" ry="20" fill="' + (on ? '#e8281f' : '#4a0c14') + '" stroke="var(--gold)" stroke-width="2.5" stroke-opacity="' + (on ? 1 : .45) + '"/>' +
    '<path d="M17 18 Q8 38 17 58 M17 18 Q26 38 17 58" fill="none" stroke="var(--gold)" stroke-width="1.6" opacity=".6"/>' +
    '<rect x="9" y="57" width="16" height="5" rx="2" fill="var(--gold)" opacity="' + (on ? 1 : .45) + '"/>' +
    '<path d="M17 62 V78 M13 78 H21" stroke="var(--gold)" stroke-width="2.5" stroke-linecap="round" opacity="' + (on ? 1 : .45) + '"/></svg></div>';
}
function draw() {
  var f = Kit.fields(), have = (+f.startAt || 0) + (+Kit.get('count', 0)), target = Math.max(1, +f.target || 1);
  var money = f.counts === 'paid', lit = Math.min(10, Math.round(have / target * 10));
  document.getElementById('title').textContent = f.title || 'Goal';
  document.getElementById('now').textContent = (money ? '$' : '') + Math.floor(have).toLocaleString();
  document.getElementById('of').textContent = '/ ' + (money ? '$' : '') + target.toLocaleString();
  var h = '';
  for (var i = 0; i < 10; i++) h += lantern(i < lit, i);
  document.getElementById('lanterns').innerHTML = h;
}
lightair.on('event', function (e) {
  var f = Kit.fields(), v = value(e, f);
  if (!v || counted[e.id]) return;
  counted[e.id] = true;
  Kit.put('count', (+Kit.get('count', 0)) + v);
  draw();
});
lightair.on('button', function (name) { if (name === 'reset') { Kit.put('count', 0); draw(); } });
lightair.on('storage', draw);
Kit.onFields(draw);
