// Reads an old HSE Audit report (F-HSE-078, the Excel .xlsm/.xlsx used before the system).
// Finds each part by its label, not by a fixed cell, so files that moved a row or two still read.
// Pure: takes an ExcelJS workbook and the pictures of each sheet (from importer.collectImages).

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// Old form items (2020, rev 05: 17 + 5) to the items of the form in the system.
// The order matters: the more exact words come first.
const ITEM_MAP = [
  [/environmental aspects/i, "p2_02"], [/qhse policy/i, "p2_01"], [/^planning/i, "p2_03"], [/implementation/i, "p2_04"], [/^checking/i, "p2_05"],
  [/management support/i, "p1_01"], [/housekeeping/i, "p1_02"], [/work at height|fall protection/i, "p1_03"], [/scaffold/i, "p1_03"],
  [/electrical/i, "p1_04"], [/heavy equipment|rigging/i, "p1_05"], [/^ptw|permit to work/i, "p1_06"], [/excavation/i, "p1_07"],
  [/environmental|medical/i, "p1_08"], [/prevention|corrective action/i, "p1_09"], [/holes|manholes|openings/i, "p1_10"],
  [/p\.?p\.?e/i, "p1_11"], [/training|voc/i, "p1_12"], [/welding/i, "p1_13"], [/fire/i, "p1_14"], [/subcontractor/i, "p1_15"], [/confined/i, "p1_16"],
];

export function text(v) {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map(r => r.text).join("");
    if ("result" in v) return text(v.result);
    if ("text" in v) return text(v.text);
    if ("error" in v) return "";
    return "";
  }
  return String(v);
}
const clean = s => text(s).replace(/\s+/g, " ").trim();
const num = v => {
  if (v && typeof v === "object" && "result" in v) v = v.result;
  if (typeof v === "number") return v;
  const m = /-?\d+(\.\d+)?/.exec(text(v).replace(/,/g, "")); return m ? Number(m[0]) : null;
};
// 0.86, 86 or "86%" -> 86
const pct = v => {
  const raw = v && typeof v === "object" && "result" in v ? v.result : v;
  const n = num(raw); if (n == null) return null;
  const whole = typeof raw === "string" && /%/.test(raw) ? n : (n <= 1.0001 ? n * 100 : n);
  return Math.round(whole * 100) / 100;
};

export function parseDate(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v && typeof v === "object" && v.result instanceof Date) return v.result.toISOString().slice(0, 10);
  const s = text(v);
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const low = s.toLowerCase(), mi = MONTHS.findIndex(x => new RegExp(`\\b${x}[a-z]*\\b`).test(low));
  const y = /\b(19|20)\d{2}\b/.exec(s);
  if (mi >= 0 && y) {
    const rest = s.replace(y[0], " ");
    let day = +((/\b([0-3]?\d)\b/.exec(rest) || [])[1]);
    if (!(day >= 1 && day <= 31)) day = 1;
    return `${y[0]}-${String(mi + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return "";
}

// The used cells of a sheet as rows: [{ r, cells: [{ c, v }] }]
function rowsOf(ws) {
  const out = [];
  ws.eachRow({ includeEmpty: false }, (row, r) => {
    const cells = [];
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      if (cell.isMerged && cell.master && cell.master.address !== cell.address) return;
      const v = cell.value; if (clean(v) !== "" || typeof v === "number") cells.push({ c, v });
    });
    if (cells.length) out.push({ r, cells });
  });
  return out;
}
const first = row => (row && row.cells[0] ? clean(row.cells[0].v) : "");
const findRow = (rows, re, from = 0) => rows.findIndex((x, i) => i >= from && x.cells.some(c => re.test(clean(c.v))));
const after = (row, re) => { const i = row.cells.findIndex(c => re.test(clean(c.v))); return i < 0 ? [] : row.cells.slice(i + 1); };

function findSheet(wb, re) { return wb.worksheets.find(ws => re.test(ws.name)); }

export function isOldHSE(wb) {
  const ws = findSheet(wb, /site performance report/i) || wb.worksheets[0];
  if (!ws) return false;
  const rows = rowsOf(ws).slice(0, 8);
  return rows.some(r => r.cells.some(c => /F-HSE-078|OC HSE Audit\s+Report/i.test(clean(c.v))));
}

export function parseOldHSE(wb, imagesBySheet = {}) {
  const warnings = [];
  const ws = findSheet(wb, /site performance report/i) || wb.worksheets[0];
  const rows = rowsOf(ws);
  const imgs = (imagesBySheet[ws.name] || []).slice().sort((a, b) => a.row - b.row || a.col - b.col);
  const out = { project: "", date: "", dateText: "", attendees: [], auditors: [], manpower: "", completion: "", number: "", score: null, prevScore: null,
    lastClosed: null, opening: "", siteTour: "", closeMeeting: "", general: [], ncrs: [], goods: [], ratings: {}, grading: null, formRev: "", warnings };

  // header
  for (const row of rows.slice(0, 8)) {
    for (const c of row.cells) { const t = clean(c.v); const m = /Form Rev\.?:?\s*(\S+)/i.exec(t); if (m) out.formRev = m[1]; }
  }
  const pRow = rows.find(x => /^project\s*:?$/i.test(first(x)) || /^project\s*:/i.test(first(x)));
  if (pRow) {
    const own = first(pRow).replace(/^project\s*:?/i, "").trim();
    const next = pRow.cells.slice(1).map(c => clean(c.v)).find(t => t && !/audit date/i.test(t));
    out.project = (own || next || "").replace(/^[\s/]+|[\s/]+$/g, "").trim();
  }
  for (const row of rows.slice(0, 10)) for (const c of row.cells) {
    const t = clean(c.v);
    if (/audit date/i.test(t)) {
      const rest = t.replace(/.*audit date\s*:?/i, "").trim() || clean((after(row, /audit date/i)[0] || {}).v);
      out.dateText = rest; out.date = parseDate(rest) || parseDate((after(row, /audit date/i)[0] || {}).v);
    }
  }
  if (!out.date) warnings.push("The audit date could not be read. Set it before importing.");

  // people: name in the first column, position in the next filled cell
  const people = (fromRe, stopRe) => {
    const i = findRow(rows, fromRe); if (i < 0) return [];
    const list = [];
    for (let k = i + 1; k < rows.length; k++) {
      const row = rows[k], t = first(row);
      if (stopRe.test(t)) break;
      if (/^name$/i.test(t)) continue;
      const pos = row.cells[1] ? clean(row.cells[1].v) : "";
      if (/^position$/i.test(pos)) continue;
      if (t) list.push({ name: t, position: pos });
    }
    return list;
  };
  out.attendees = people(/key people attended/i, /^auditors?\s*:?$|current manpower/i);
  out.auditors = people(/^auditors?\s*:?$/i, /current manpower|opening meeting/i);

  // numbers block
  const val = re => { const row = rows.find(x => x.cells.some(c => re.test(clean(c.v)))); return row ? after(row, re) : []; };
  out.manpower = num((val(/current manpower/i)[0] || {}).v) ?? "";
  out.completion = pct((val(/process completion|progress of completion/i)[0] || {}).v) ?? "";
  out.number = clean((val(/audit number/i)[0] || {}).v);
  // A score label can have two numbers after it: the visible one is the merged box, the last one.
  const lastNum = cells => { const ns = cells.filter(c => num(c.v) != null); return ns.length ? ns[ns.length - 1].v : null; };
  out.score = pct(lastNum(val(/current audit score/i)));
  out.prevScore = pct(lastNum(val(/previous audit score/i)));
  out.lastClosed = pct(lastNum(val(/correcting last audit|last audit violations/i)));
  if (out.score == null) warnings.push("No current audit score on the report page.");

  // free text blocks
  const block = (startRe, stopRe) => {
    const i = findRow(rows, startRe); if (i < 0) return "";
    const lines = [];
    const own = first(rows[i]).replace(startRe, "").replace(/^[\s:]+/, "").trim(); if (own) lines.push(own);
    for (let k = i + 1; k < rows.length && !stopRe.test(first(rows[k])); k++) { const t = rows[k].cells.map(c => text(c.v).trim()).filter(Boolean).join(" "); if (t) lines.push(t); }
    return lines.join("\n").trim();
  };
  out.opening = block(/^opening meeting\s*:?/i, /^site tour|^classification|^project history/i);
  out.siteTour = block(/^site tour\s*:?/i, /^classification|^project history|^close meeting/i);
  out.closeMeeting = block(/^close meeting\s*:?/i, /^general view|^the observed violations/i);

  // sections by row
  const rGeneral = (rows[findRow(rows, /^general view$/i)] || {}).r;
  const rViol = (rows[findRow(rows, /observed violations/i)] || {}).r;
  const gpIdx = rows.map((x, i) => (/examples of good practice/i.test(first(x)) ? i : -1)).filter(i => i >= 0);
  const rGood = gpIdx.length ? rows[gpIdx[0]].r : Infinity;
  if (rGeneral && rViol) out.general = imgs.filter(im => im.row > rGeneral && im.row < rViol);

  // NCR table: header row with Remarks / Reference / Responsibility / Deadline
  if (rViol) {
    const hdr = rows.find(x => x.r > rViol && x.cells.some(c => /remarks/i.test(clean(c.v))));
    const col = re => { const c = hdr && hdr.cells.find(c => re.test(clean(c.v))); return c ? c.c : null; };
    const cRem = col(/remarks/i) || 2, cRef = col(/reference/i), cResp = col(/responsib/i), cDue = col(/deadline/i);
    const starts = rows.filter(x => x.r > rViol && x.r < rGood && x.cells[0] && x.cells[0].c === 1 && num(x.cells[0].v) != null && /^\d+$/.test(clean(x.cells[0].v)));
    const stops = rows.filter(x => x.r > rViol && /^n°|^no\.?$/i.test(first(x))).map(x => x.r).concat([rGood]);
    starts.forEach((x, k) => {
      const end = Math.min(starts[k + 1] ? starts[k + 1].r : Infinity, ...stops.filter(s => s > x.r));
      const cell = c => (c ? x.cells.find(q => q.c === c) : null);
      const ref = clean((cell(cRef) || {}).v);
      const desc = text((cell(cRem) || {}).v).replace(/\s*\n\s*/g, "\n").trim();
      out.ncrs.push({
        seq: +clean(x.cells[0].v), description: desc, ref,
        severity: /serious/i.test(ref) ? "Serious" : /major/i.test(ref) ? "Major" : "Minor",
        responsible: clean((cell(cResp) || {}).v), deadline: cDue ? parseDate((cell(cDue) || {}).v) : "",
        photos: imgs.filter(im => im.row >= x.r && im.row < end),
      });
    });
    if (!out.ncrs.length) warnings.push("No findings were found in the violations table.");
  }

  // good practice: each line of text, with the pictures from its row down to the next line
  if (gpIdx.length) {
    const lines = rows.filter(x => x.r > rGood && first(x) && !/examples of good practice/i.test(first(x)));
    const all = lines.map(x => ({ r: x.r, text: text(x.cells[0].v).replace(/\s*\n\s*/g, "\n").trim(), photos: [] }));
    for (const im of imgs.filter(im => im.row >= rGood)) {
      let host = null; for (const g of all) if (g.r <= im.row) host = g;
      (host || all[0])?.photos.push(im);
    }
    out.goods = all.filter(g => g.text);
  }

  // grading sheet
  const gs = findSheet(wb, /grading|appraisal/i);
  if (gs) {
    const gr = rowsOf(gs), g = { period: "", periodDate: "", total: null, items: [], serious: null, repeated: null };
    const per = gr.find(x => x.cells.some(c => /appraisal period/i.test(clean(c.v))));
    if (per) { g.period = clean((after(per, /appraisal period/i)[0] || {}).v); g.periodDate = parseDate(g.period); }
    let part = 1;
    for (const x of gr) {
      const label = x.cells.map(c => clean(c.v)).join(" ");
      if (/part\s*\(?2\)?/i.test(label) && /management system/i.test(label) && !/total/i.test(label)) part = 2;
      const m = /^\s*(\d{1,2})\s*-\s*([^:]+)/.exec(first(x));
      if (m) {
        const w = x.cells.find(c => c.c > x.cells[0].c && typeof num(c.v) === "number");
        const wi = x.cells.indexOf(w), rate = x.cells[wi + 1];
        g.items.push({ no: +m[1], title: m[2].trim(), part, weight: w ? num(w.v) : null, rating: rate ? pct(rate.v) : null });
      }
      if (/total project score/i.test(label)) g.total = pct(lastNum(x.cells.slice(1)));
      const realNum = cells => { const c = cells.find(q => q.c <= 8 && typeof (q.v && typeof q.v === "object" ? q.v.result : q.v) === "number"); return c ? num(c.v) : null; };
      if (/^part\s*\(3\)/i.test(first(x))) { const nx = gr[gr.indexOf(x) + 1]; g.serious = realNum(x.cells.slice(1)) ?? (nx ? realNum(nx.cells.slice(1)) : null); }
      if (/^part\s*\(4\)/i.test(first(x))) g.repeated = realNum(x.cells.slice(1));
    }
    out.grading = g;
    // ratings on the current form, old items joined where the form merged them
    const sums = {};
    for (const it of g.items) {
      const hit = ITEM_MAP.find(([re]) => re.test(it.title)); if (!hit) continue;
      const id = hit[1], s = sums[id] || (sums[id] = { w: 0, wr: 0 });
      if (it.rating != null && it.weight) { s.w += it.weight; s.wr += it.weight * it.rating; }
    }
    for (const [id, s] of Object.entries(sums)) if (s.w) out.ratings[id] = Math.round(s.wr / s.w);
    const sameMonth = g.periodDate && out.date && g.periodDate.slice(0, 7) === out.date.slice(0, 7);
    const sameScore = g.total != null && out.score != null && Math.abs(g.total - out.score) < 0.6;
    if (!sameMonth && !sameScore) {
      out.gradingStale = true;
      warnings.push(`The grading sheet is for ${g.period || "another date"} (${g.total != null ? g.total.toFixed(1) + "%" : "no total"}), not this audit. The score is taken from the report page (${out.score != null ? out.score + "%" : "–"}) and the item ratings are left out.`);
      out.ratings = {};
    }
  } else warnings.push("No grading sheet in the file. Only the score from the report page comes in.");
  return out;
}
