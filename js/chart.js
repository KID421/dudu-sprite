/* 每月趨勢圖：新約、續約堆疊長條，點選任一月份即可看數字 */
(function () {
  'use strict';
  const fmt = n => n.toLocaleString('zh-TW', { maximumFractionDigits: 2 });

  function niceMax(v) {
    if (v <= 4) return 4;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    return [1, 2, 4, 5, 8, 10].map(k => k * p).find(k => k >= v);
  }
  // 頂端圓角、底部平直
  const bar = (x, y, w, h, r) => {
    r = Math.min(r, h, w / 2);
    return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
  };

  function draw(box, data) {
    const W = Math.max(260, box.clientWidth);
    const H = 210, left = 42, right = 4, top = 12, bottom = 40;
    const plotW = W - left - right, plotH = H - top - bottom;
    const max = niceMax(Math.max(...data.map(d => d.total)));
    const band = plotW / data.length;
    const bw = Math.min(24, band * 0.62);
    const y = v => top + plotH * (1 - v / max);
    let sel = data.reduce((a, d, i) => (d.has ? i : a), data.length - 1);
    const every = Math.ceil(data.length / Math.floor(plotW / 30));

    let svg = '';
    for (const f of [0, 0.5, 1]) {
      const v = max * f;
      svg += `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" class="${f ? 'grid' : 'base'}"/>` +
        `<text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
    }
    data.forEach((d, i) => {
      const x = left + band * i + (band - bw) / 2;
      const [yy, m] = d.ym.split('-').map(Number);
      const hr = plotH * d.r / max, hn = plotH * d.n / max;
      const gap = hr > 0 && hn > 2 ? 2 : 0;
      svg += `<g class="col" data-i="${i}">` +
        `<rect class="hit" x="${left + band * i}" y="${top}" width="${band}" height="${H - top}"/>` +
        (hr > 0 ? `<path class="renew" d="${bar(x, y(d.r), bw, hr, hn > 0 ? 0 : 4)}"/>` : '') +
        (hn > 0 ? `<path class="new" d="${bar(x, y(d.total), bw, hn - gap, 4)}"/>` : '') +
        ((data.length - 1 - i) % every === 0 ? `<text x="${x + bw / 2}" y="${H - 22}" text-anchor="middle">${m}月</text>` : '') +
        ((i === 0 && !(m > 1 && (13 - m) * band < 40)) || m === 1 ? `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" class="year">${yy}</text>` : '') + '</g>';
    });
    box.innerHTML = '<p class="readout" aria-live="polite"></p>' +
      `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="每月業績趨勢圖，數字列在下方表格">${svg}</svg>`;

    const show = i => {
      sel = i;
      const d = data[i];
      const [yy, m] = d.ym.split('-').map(Number);
      box.querySelector('.readout').innerHTML = `<b>${yy}年${m}月</b>` + (d.has
        ? `<span><i class="key new"></i>新約 ${fmt(d.n)}</span><span><i class="key renew"></i>續約 ${fmt(d.r)}</span><span>共 ${fmt(d.total)} 張</span>`
        : '<span><i class="key new"></i>新約</span><span><i class="key renew"></i>續約</span><span>沒有登錄</span>');
      box.querySelectorAll('.col').forEach(g => g.classList.toggle('on', +g.dataset.i === i));
    };
    box.querySelectorAll('.col').forEach(g => {
      g.addEventListener('click', () => show(+g.dataset.i));
      g.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(+g.dataset.i); });
    });
    show(sel);
  }

  window.Chart = { draw, fmt };
})();
