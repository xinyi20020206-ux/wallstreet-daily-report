// 华尔街聚合每日抓取：读取「已置顶频道」→ 抓过去 N 小时消息 → 按五类生成摘要
// 用法：在 discord.com 页面里整段注入，立即后台运行。
//   进度：window.__daily.status（running/done）、done/total
//   读取：window.__dailyShow('宏观', 0) 把该类第 0 段摘要写进页面隐藏 <article>，再用 get_page_text 读
//   回看更长时间：注入前设 window.__dailyHours = 48
(async () => {
  const G = '1189492691352956989';
  const HOURS = window.__dailyHours || 24;
  const since = Date.now() - HOURS * 3600e3;
  const TYPE_ORDER = ['宏观', '数据', '海外', '中文观点', '中文喊单', '未分类'];
  // 已知频道的类别和处理方式；置顶区新增的频道会归到「未分类」
  const TYPES = {
    '1367915354877198388': ['宏观'], '1378113491587567697': ['宏观'], '1385361358194872400': ['宏观'], '1483457379755491540': ['宏观'],
    '1361043511763403088': ['数据', 'snapshot'], '1371878471365689354': ['数据', 'liquidation'], '1371878443079438409': ['数据', 'spot'],
    '1361043391944724749': ['海外'], '1361043457283592432': ['海外'], '1441119380808269834': ['海外'], '1367915076774002860': ['海外'],
    '1367915222479933480': ['海外'], '1367915191924166818': ['海外'], '1483492911776665691': ['海外'], '1483492955569524917': ['海外'],
    '1417521230856323082': ['海外'], '1372960881767354539': ['海外'], '1509751446843949096': ['海外'], '1501314452132466819': ['海外'],
    '1501314875471827075': ['海外'], '1378317533475766362': ['海外'], '1371900523774742538': ['海外'], '1466701885636612096': ['海外'],
    '1371907283050696874': ['海外'], '1503814618961805332': ['海外'], '1361033949744463922': ['海外'],
    '1373391076374872205': ['中文观点'], '1401187420656898058': ['中文观点'], '1398359937087701132': ['中文观点'],
    '1499486541666582608': ['中文喊单'], '1360962986688254012': ['中文喊单'], '1465773835017130016': ['中文喊单'], '1415335804884090890': ['中文喊单'],
    '1353374726063525999': ['中文喊单'], '1459524335692808356': ['中文喊单'], '1373408084487311581': ['中文喊单'], '1360963304155254805': ['中文喊单'],
    '1415727601485480007': ['中文喊单'], '1527028788481884170': ['中文喊单'], '1388765119265243178': ['中文喊单'], '1447672385045270649': ['中文喊单'],
    '1361034031189463323': ['中文喊单'],
  };
  const MAX_MSG = 250, MAX_STEPS = 10, MSGS_PER_CH = 60, PART_LEN = 30000;
  // 长文类频道多留一些字
  const MSG_LEN = { '宏观': 1200, '中文观点': 1200 };
  const STABLES = /^(USDT|USDC|FDUSD|TUSD|XUSD|RWUSD|BFUSD|USD1|DAI|USDE|USDP|PYUSD|WBTC|WBETH|BETH)$/;

  const D = window.__daily = { status: 'running', done: 0, total: 0, hours: HOURS, startedAt: Date.now(), channels: [], errors: [] };

  // 窗口在后台时 setTimeout 会被压到约 1 分钟一次，计时改用 Worker
  let seq = 0; const pend = {};
  const worker = new Worker(URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data),e.data.ms)'], { type: 'text/javascript' })));
  worker.onmessage = e => { const f = pend[e.data.id]; delete pend[e.data.id]; f && f(); };
  const sleep = ms => new Promise(r => { const id = ++seq; pend[id] = r; worker.postMessage({ id, ms }); });

  // 后台时滚动事件不会自动派发，需要手动触发列表才会加载
  const scrollTo = (el, y) => { el.scrollTop = y; el.dispatchEvent(new Event('scroll')); };
  const chatScroller = () => { const l = document.querySelector('[data-list-id="chat-messages"]'); return l ? l.parentElement.parentElement : null; };
  const go = id => { history.pushState({}, '', `/channels/${G}/${id}`); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); };

  // 1. 读取「已置顶频道」区
  const sc = document.querySelector('#channels');
  const rows = new Map();
  const grabSidebar = () => sc.querySelectorAll('li').forEach(li => {
    const top = Math.round(li.getBoundingClientRect().top + sc.scrollTop);
    const a = li.querySelector('a[data-list-item-id^="channels___"]');
    const h3 = li.querySelector('h3');
    const cat = li.querySelector('[data-list-item-id^="channels___"][aria-expanded]');
    if (a) {
      const id = a.getAttribute('data-list-item-id').slice(11);
      const name = (li.getAttribute('data-dnd-name') || a.innerText).normalize('NFKC').replace(/\s+/g, '').replace(/^[^\p{L}\p{N}]+/u, '');
      if (!rows.has('c' + id)) rows.set('c' + id, { kind: 'c', id, name, top });
    } else if (cat || h3) {
      const n = (cat ? li.innerText : h3.innerText).replace(/[\s-]+/g, '');
      if (!rows.has('h' + n)) rows.set('h' + n, { kind: 'h', name: n, top });
    }
  });
  scrollTo(sc, 0); await sleep(400); grabSidebar();
  for (let y = 0; y <= 3000; y += 300) { scrollTo(sc, y); await sleep(200); grabSidebar(); }
  scrollTo(sc, 0);
  let section = ''; const pinned = [];
  [...rows.values()].sort((a, b) => a.top - b.top).forEach(r => {
    if (r.kind === 'h') section = r.name;
    else if (section === '已置顶频道' && !pinned.find(p => p.id === r.id)) pinned.push(r);
  });
  D.total = pinned.length;

  // 2. 逐个频道抓取
  const harvest = (cid, store) => {
    let last = '';
    document.querySelectorAll(`li[id^="chat-messages-${cid}-"]`).forEach(li => {
      const mid = li.id.split('-').pop();
      const a = li.querySelector('[id^="message-username-"]');
      if (a) last = a.innerText.split('\n')[0].trim();
      if (store[mid]) return;
      const t = li.querySelector('time'), c = li.querySelector('[id^="message-content-"]'), acc = li.querySelector('[id^="message-accessories-"]');
      store[mid] = { t: t ? t.getAttribute('datetime') : '', a: last, c: c ? c.innerText.slice(0, 3000) : '', acc: acc ? acc.innerText.slice(0, 4000) : '', img: li.querySelectorAll('[class*="imageWrapper"]').length };
    });
  };
  const oldest = store => Object.values(store).map(m => m.t).filter(Boolean).sort()[0];
  const pullUp = async (cid, store) => {
    harvest(cid, store);
    for (let step = 0, stuck = 0; step < MAX_STEPS; step++) {
      const n = Object.keys(store).length, o = oldest(store);
      if (!n || (o && Date.parse(o) < since) || n >= MAX_MSG) break;
      const s = chatScroller(); if (!s) break;
      scrollTo(s, 0);
      for (let g = 0; g < 6000; g += 400) { await sleep(400); harvest(cid, store); if (Object.keys(store).length > n) break; }
      if (Object.keys(store).length === n && ++stuck >= 2) break;
    }
  };
  // 论坛帖子默认从最早的消息打开，要往下滚到最新
  const pullDown = async (cid, store) => {
    harvest(cid, store);
    for (let step = 0, stuck = 0; step < MAX_STEPS; step++) {
      const n = Object.keys(store).length;
      const s = chatScroller(); if (!s) break;
      scrollTo(s, s.scrollHeight);
      for (let g = 0; g < 4000; g += 400) { await sleep(400); harvest(cid, store); if (Object.keys(store).length > n) break; }
      if (Object.keys(store).length === n && ++stuck >= 2) break;
    }
  };

  for (const ch of pinned) {
    const [type, mode] = TYPES[ch.id] || ['未分类'];
    const rec = { id: ch.id, name: ch.name, type, mode: mode || 'text', forum: false, msgs: [] };
    try {
      go(ch.id);
      let forumIds = [];
      for (let w = 0; w < 8000; w += 300) {
        if (document.querySelector(`li[id^="chat-messages-${ch.id}-"]`)) break;
        forumIds = [...document.querySelectorAll('[data-item-id]')].map(e => e.getAttribute('data-item-id')).filter(x => /^\d{15,}$/.test(x));
        if (forumIds.length) break;
        await sleep(300);
      }
      await sleep(700);
      const store = {};
      if (forumIds.length) {
        rec.forum = true;
        for (const tid of forumIds.slice(0, 3)) {
          go(tid);
          for (let w = 0; w < 7000 && !document.querySelector(`li[id^="chat-messages-${tid}-"]`); w += 300) await sleep(300);
          await sleep(700);
          await pullDown(tid, store);
        }
      } else {
        await pullUp(ch.id, store);
      }
      rec.msgs = Object.values(store).filter(m => m.t && Date.parse(m.t) >= since).sort((a, b) => a.t.localeCompare(b.t));
    } catch (e) { D.errors.push(ch.name + ': ' + e.message); }
    D.channels.push(rec); D.done++;
    await sleep(400);
  }

  // 3. 清洗与汇总
  const pad = n => String(n).padStart(2, '0');
  const hm = t => { const d = new Date(t); return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  // get_page_text 会拦截含 ?&=% 的内容，换成全角保留语义
  const safe = s => s.replace(/%/g, '％').replace(/\?/g, '？').replace(/&/g, '＆').replace(/=/g, '＝');
  const clean = m => {
    let t = ((m.c || '') + '\n' + (m.acc || '')).trim();
    t = t.replace(/回复消息：([\s\S]*?)回复内容：/, (_, q) => '[回复:' + q.replace(/\s+/g, ' ').trim().slice(0, 60) + '] ');
    const parts = t.split(/\n?-{8,}\n?/);
    if (parts.length > 1) t = parts[0]; // 只留原文，丢掉机翻
    t = t.replace(/https?:\/\/([^\/\s]+)\S*/g, '<$1>').replace(/\s+/g, ' ').replace(/^(@\S+\s*)+/, '').trim();
    return safe(t);
  };
  const money = (num, unit) => parseFloat(num.replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[unit] || 1);
  const fmtUsd = v => v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : (v / 1e3).toFixed(0) + 'K';

  const renderText = rec => {
    const seenTxt = new Set(); const lines = [];
    rec.msgs.forEach(m => {
      const t = clean(m);
      if (t.length < 6 || /^(早上好|早安|晚安|gm\b|good morning|live now|直播)/i.test(t)) return;
      // 同一条消息常带不同 emoji 重发，去重时只比文字和数字
      const key = t.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 80); if (seenTxt.has(key)) return; seenTxt.add(key);
      lines.push(`- ${hm(m.t)} ${m.a.slice(0, 16)}: ${t.slice(0, MSG_LEN[rec.type] || 500)}${m.img ? ' [图]' : ''}`);
    });
    // 量太大时保留最长的，再按时间排回去
    if (lines.length > MSGS_PER_CH) return lines.map((l, i) => [l, i]).sort((a, b) => b[0].length - a[0].length).slice(0, MSGS_PER_CH).sort((a, b) => a[1] - b[1]).map(x => x[0]).concat([`- （另有 ${lines.length - MSGS_PER_CH} 条较短消息未列出）`]);
    return lines;
  };
  const renderLiquidation = rec => {
    const ev = [];
    rec.msgs.forEach(m => {
      const t = clean(m).replace(/％/g, '%');
      const r = t.match(/(\S+?)\s*\[(\w+)\]\s*(\S+)\s*(多头|空头)\s*爆仓.*?爆仓金额[：:]\s*\$([\d.,]+)([KMB]?).*?强平价格[：:]\s*\$([\d.,]+)/);
      if (r) ev.push({ t: m.t, sym: r[1].replace('/', ''), ex: r[2], side: r[4], usd: money(r[5], r[6]), px: r[7] });
    });
    if (!ev.length) return ['- 无可解析的爆仓记录'];
    const sum = side => ev.filter(e => e.side === side).reduce((s, e) => s + e.usd, 0);
    const bySym = {}; ev.forEach(e => { const k = bySym[e.sym] = bySym[e.sym] || { n: 0, long: 0, short: 0 }; k.n++; k[e.side === '多头' ? 'long' : 'short'] += e.usd; });
    const lines = [`- 共 ${ev.length} 笔大额爆仓；多头 ${fmtUsd(sum('多头'))}，空头 ${fmtUsd(sum('空头'))}`];
    Object.entries(bySym).sort((a, b) => (b[1].long + b[1].short) - (a[1].long + a[1].short)).slice(0, 8)
      .forEach(([s, v]) => lines.push(`- ${s}: ${v.n} 笔，多头 ${fmtUsd(v.long)} / 空头 ${fmtUsd(v.short)}`));
    lines.push('- 单笔最大：');
    ev.sort((a, b) => b.usd - a.usd).slice(0, 5).forEach(e => lines.push(`  - ${hm(e.t)} ${e.sym} ${e.ex} ${e.side} ${fmtUsd(e.usd)} 强平价 ${e.px}`));
    return lines;
  };
  const renderSpot = rec => {
    const by = {};
    rec.msgs.forEach(m => {
      const t = clean(m).replace(/％/g, '%');
      const tok = t.match(/#(\S+?)\s*-\s*Unusual\s*(buy|sell)/i); if (!tok) return;
      // 机翻会把币名里的 P 换成「现价」（#JU现价 = JUP，#现价OLYX = POLYX）
      tok[1] = tok[1].replace(/现价/g, 'P').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (!tok[1] || STABLES.test(tok[1])) return;
      const amt = t.match(/activity\s*([\d.]+)([KM]?)\s*USDT/i);
      const px = t.match(/现价[：:]\s*([\d.]+)\s*\(([-+\d.]+)/);
      const k = by[tok[1]] = by[tok[1]] || { n: 0, buy: 0, sell: 0, usdt: 0, px: '', chg: '' };
      k.n++; k[tok[2].toLowerCase()]++; if (amt) k.usdt += money(amt[1], amt[2]); if (px) { k.px = px[1]; k.chg = px[2]; }
    });
    const arr = Object.entries(by).sort((a, b) => b[1].n - a[1].n);
    if (!arr.length) return ['- 无可解析的异常记录'];
    return [`- 共 ${rec.msgs.length} 条提醒，去掉稳定币后涉及 ${arr.length} 个币`].concat(arr.slice(0, 15).map(([s, v]) =>
      `- ${s}: ${v.n} 次（买 ${v.buy} / 卖 ${v.sell}），累计 ${fmtUsd(v.usdt)} USDT，最新价 ${v.px}${v.chg ? '（' + v.chg + '％）' : ''}`));
  };
  // 持仓快照只看每个交易员最新一条
  const renderSnapshot = rec => {
    const latest = {}; rec.msgs.forEach(m => { latest[m.a] = m; });
    return Object.values(latest).map(m => `- ${hm(m.t)} ${m.a}: ${clean(m).slice(0, 1500)}`);
  };
  const RENDER = { text: renderText, liquidation: renderLiquidation, spot: renderSpot, snapshot: renderSnapshot };

  D.digest = {}; D.parts = {};
  for (const type of TYPE_ORDER) {
    const recs = D.channels.filter(r => r.type === type);
    if (!recs.length) continue;
    const blocks = []; const quiet = [];
    recs.forEach(r => {
      if (!r.msgs.length) { quiet.push(r.name); return; }
      blocks.push([`### ${r.name}｜${HOURS}h ${r.msgs.length} 条${r.forum ? '（论坛）' : ''}`].concat(RENDER[r.mode](r)).join('\n'));
    });
    if (quiet.length) blocks.push(`### 无更新\n- ${quiet.join('、')}`);
    const parts = [''];
    blocks.forEach(b => { if (parts[parts.length - 1].length + b.length > PART_LEN && parts[parts.length - 1]) parts.push(''); parts[parts.length - 1] += b + '\n\n'; });
    D.parts[type] = parts;
  }
  D.stats = D.channels.map(r => `${r.type}|${r.name}|${r.msgs.length}`);
  D.status = 'done'; D.endedAt = Date.now();
})();

window.__dailyShow = (type, part = 0) => {
  let art = document.getElementById('__dailyDigest');
  if (!art) {
    art = document.createElement('article'); art.id = '__dailyDigest';
    Object.assign(art.style, { position: 'fixed', left: '0', top: '0', width: '1px', height: '1px', overflow: 'hidden', opacity: '0.01', zIndex: 1 });
    document.body.appendChild(art);
  }
  const parts = (window.__daily.parts || {})[type] || [''];
  art.innerText = parts[part] || '';
  return `${type} 第 ${part + 1}/${parts.length} 段，${(parts[part] || '').length} 字`;
};

// 全部类别合在一起不超过 maxLen 时一次读完；超了返回 false，改用 __dailyShow 分段读
window.__dailyShowAll = (maxLen = 45000) => {
  const P = window.__daily.parts || {};
  const text = ['宏观', '数据', '海外', '中文观点', '中文喊单', '未分类'].filter(t => P[t]).map(t => `## 【${t}】\n` + P[t].join('')).join('\n');
  if (text.length > maxLen) return `false：共 ${text.length} 字，超过 ${maxLen}，请分段读取`;
  window.__dailyShow('宏观');
  document.getElementById('__dailyDigest').innerText = text;
  return `true：共 ${text.length} 字`;
};
'harvest started';
