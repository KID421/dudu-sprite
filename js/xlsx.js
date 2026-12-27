/* 讀寫 .xlsx 的最小實作（不依賴外部套件，離線可用） */
(function () {
  'use strict';
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  /* ---------- 讀取 ---------- */
  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function listEntries(buf) {
    const dv = new DataView(buf);
    let end = buf.byteLength - 22;
    while (end >= 0 && dv.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('這不是有效的 .xlsx 檔');
    const count = dv.getUint16(end + 10, true);
    let p = dv.getUint32(end + 16, true);
    const entries = new Map();
    for (let i = 0; i < count; i++) {
      const nameLen = dv.getUint16(p + 28, true);
      entries.set(dec.decode(new Uint8Array(buf, p + 46, nameLen)), {
        method: dv.getUint16(p + 10, true),
        size: dv.getUint32(p + 20, true),
        offset: dv.getUint32(p + 42, true)
      });
      p += 46 + nameLen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    return entries;
  }

  async function readText(buf, entries, name) {
    const e = entries.get(name);
    if (!e) return null;
    const dv = new DataView(buf);
    const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
    const raw = new Uint8Array(buf, start, e.size);
    return dec.decode(e.method === 0 ? raw : await inflate(raw));
  }

  const parseXml = text => new DOMParser().parseFromString(text, 'application/xml');
  const tags = (node, name) => Array.from(node.getElementsByTagNameNS('*', name));
  // 略過注音標示（rPh），只取真正的文字
  const plainText = node => tags(node, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');

  function colIndex(ref) {
    let n = 0;
    for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64;
    return n - 1;
  }

  /** 回傳 [{ name, rows }]，rows[列][欄]，空格為 undefined */
  async function read(buf) {
    const entries = listEntries(buf);
    const wbText = await readText(buf, entries, 'xl/workbook.xml');
    const relText = await readText(buf, entries, 'xl/_rels/workbook.xml.rels');
    if (!wbText || !relText) throw new Error('這不是有效的 .xlsx 檔');
    const rels = new Map(tags(parseXml(relText), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
    const ssText = await readText(buf, entries, 'xl/sharedStrings.xml');
    const strings = ssText ? tags(parseXml(ssText), 'si').map(plainText) : [];
    const out = [];
    for (const s of tags(parseXml(wbText), 'sheet')) {
      const rid = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id');
      const target = rels.get(rid) || '';
      const text = await readText(buf, entries, target.startsWith('/') ? target.slice(1) : 'xl/' + target);
      if (!text) continue;
      const rows = [];
      for (const c of tags(parseXml(text), 'c')) {
        const ref = c.getAttribute('r');
        const type = c.getAttribute('t');
        const v = tags(c, 'v')[0];
        let value;
        if (type === 'inlineStr') value = plainText(c);
        else if (!v) continue;
        else if (type === 's') value = strings[+v.textContent];
        else if (type === 'str' || type === 'e') value = v.textContent;
        else value = Number(v.textContent);
        const r = parseInt(ref.replace(/\D+/g, ''), 10) - 1;
        (rows[r] = rows[r] || [])[colIndex(ref)] = value;
      }
      out.push({ name: s.getAttribute('name'), rows });
    }
    return out;
  }

  /* ---------- 寫入 ---------- */
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function zip(files) {
    const parts = [];
    const central = [];
    let offset = 0;
    for (const [name, text] of files) {
      const nameBytes = enc.encode(name);
      const data = enc.encode(text);
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(12, 0x21, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true);
      parts.push(local.buffer, nameBytes, data);
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true);
      cd.setUint16(14, 0x21, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, data.length, true);
      cd.setUint32(24, data.length, true);
      cd.setUint16(28, nameBytes.length, true);
      cd.setUint32(42, offset, true);
      central.push(cd.buffer, nameBytes);
      offset += 30 + nameBytes.length + data.length;
    }
    const size = central.reduce((s, p) => s + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  const xml = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function colName(i) {
    let s = '';
    for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s;
    return s;
  }

  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const STYLE = { normal: 0, head: 1, total: 2, percent: 3 };
  const STYLES = `${HEAD}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>` +
    '<fonts count="2"><font><sz val="12"/><name val="Microsoft JhengHei"/></font><font><b/><sz val="12"/><name val="Microsoft JhengHei"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE27A"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  /** sheets: [{ name, widths, rows: [{ style, cells }] }]；cells 可為值或 { v, style } */
  function write(sheets) {
    const sheetXml = sh => {
      const cols = sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
      const rows = sh.rows.map((row, r) => `<row r="${r + 1}">` + row.cells.map((cell, c) => {
        const isObj = cell !== null && typeof cell === 'object';
        const v = isObj ? cell.v : cell;
        if (v === null || v === undefined || v === '') return '';
        const s = STYLE[(isObj && cell.style) || row.style || 'normal'];
        const ref = colName(c) + (r + 1);
        return typeof v === 'number'
          ? `<c r="${ref}" s="${s}"><v>${v}</v></c>`
          : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      }).join('') + '</row>').join('');
      return `${HEAD}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows}</sheetData></worksheet>`;
    };
    const n = sheets.length;
    const ids = sheets.map((_, i) => i + 1);
    return zip([
      ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${ids.map(i => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${ids.map(i => `<Relationship Id="rId${i}" Type="${REL}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', STYLES],
      ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)])
    ]);
  }

  window.Xlsx = { read, write };
})();
