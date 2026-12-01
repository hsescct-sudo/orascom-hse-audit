// Settings, Workflow: the stages an audit and an NCR go through, who moves them, and how many are where now.
// The map is drawn from the rules in the code, so it always matches how the system works.
import * as S from "../store.js";
import * as M from "../model.js";
import { setTitle, link, currentModule } from "../app.js";
import { esc, toast, todayISO, daysBetween } from "../ui.js";

const LANES = { audit: ["Auditor", "Approver", "Project team"], ncr: ["Auditor", "Project team", "Approver"] };

function data(mod, today = todayISO()) {
  const audits = M.audits(mod), ncrs = M.ncrs(mod);
  const avg = (list, from) => { const d = list.map(from).filter(x => x != null && x >= 0); return d.length ? Math.round(d.reduce((a, b) => a + b, 0) / d.length) : 0; };
  const since = iso => (iso ? daysBetween(String(iso).slice(0, 10), today) : null);
  const plans = M.plans(mod).filter(p => ["planned", "due", "overdue"].includes(M.planStatus(p, today)));
  const draft = audits.filter(a => a.status === "draft"), sub = audits.filter(a => a.status === "submitted");
  const appr = audits.filter(a => a.status === "approved" && !(a.sent && a.sent.date)), sent = audits.filter(a => a.status === "approved" && a.sent && a.sent.date);
  const due = M.dueDays();
  const open = ncrs.filter(n => n.status === "Open"), rev = ncrs.filter(n => n.status === "Review");
  return {
    audit: {
      states: [
        { id: "plan", name: "Planned", lane: 0, col: 0, n: plans.length, late: plans.filter(p => M.planStatus(p, today) === "overdue").length, start: true, lateRule: "Late when the planned month has passed and no audit was started." },
        { id: "draft", name: "Draft", lane: 0, col: 1, n: draft.length, avg: avg(draft, a => since(a.date)), late: 0, lateRule: "No time limit. The days count from the audit date." },
        { id: "sub", name: "Submitted", lane: 1, col: 2, n: sub.length, avg: avg(sub, a => since(a.submitted_at)), late: 0, lateRule: "No time limit. The days count from the day it was sent for approval." },
        { id: "appr", name: "Approved", lane: 1, col: 3, n: appr.length, avg: avg(appr, a => since(a.date)), late: appr.filter(a => M.sendOverdue(a, today)).length, lateRule: "Late when the report is not e-mailed within 7 days of the audit date (P-20 7.4)." },
        { id: "sent", name: "Report sent", lane: 2, col: 4, n: sent.length, end: true, late: 0, lateRule: "The end of the audit." },
      ],
      trans: [
        { from: "plan", to: "draft", label: "Start audit", who: "Admin, Approver, Auditor", need: ["From the audit plan, or New audit"], mail: "" },
        { from: "draft", to: "sub", label: "Submit", who: "An auditor on the audit, or an Admin", need: ["The checks on the Finish step: every item rated, manpower, attendees, every NCR with a responsible person and a deadline"], mail: "" },
        { from: "sub", to: "draft", label: "Return", back: true, who: "Approver or Admin who was not on the audit", need: ["A note of what needs to change"], mail: "" },
        { from: "sub", to: "appr", label: "Approve", who: "Approver or Admin who was not on the audit", need: ["Nobody approves an audit they were on"], mail: "" },
        { from: "appr", to: "sent", label: "E-mail report", who: "Approver or Admin", need: ["Within 7 days of the audit date (P-20 7.4)"], mail: "The report and the link to close the NCRs go to the project" },
      ],
    },
    ncr: {
      states: [
        { id: "open", name: "Open", lane: 0, col: 0, n: open.length, avg: avg(open, x => since(x.date)), late: open.filter(x => M.ncrState(x, today) === "overdue").length, start: true, lateRule: `Late after its deadline. A new NCR gets ${due.Serious} day${due.Serious === 1 ? "" : "s"} for Serious, ${due.Major} for Major and ${due.Minor} for Minor.`, dueEdit: true },
        { id: "rev", name: "Evidence review", lane: 2, col: 2, n: rev.length, avg: avg(rev, x => since(x.received_at || x.ca_date)), late: 0, lateRule: "No time limit. The days count from when the evidence came in." },
        { id: "closed", name: "Closed", lane: 2, col: 4, n: ncrs.filter(n => n.status === "Closed").length, end: true, late: 0, lateRule: "Counts in the close rate." },
        { id: "carry", name: "Repeated", lane: 0, col: 4, n: ncrs.filter(n => n.status === "Carried").length, end: true, late: 0, lateRule: "Found again at the next audit. It goes on as a new NCR there." },
      ],
      trans: [
        { from: "open", to: "rev", label: "Send evidence", who: "Project team from the e-mail link, or an Auditor", need: ["What was done to correct it", "At least one evidence photo (P-20 7.10)"], mail: "" },
        { from: "rev", to: "open", label: "Return", back: true, who: "Admin, Approver, Auditor", need: ["A short reason"], mail: "" },
        { from: "rev", to: "closed", label: "Approve and close", who: "Admin, Approver, Auditor", need: ["Signature"], mail: "" },
        { from: "open", to: "carry", label: "Found again", who: "The auditor at the next audit", need: ["Checked on the Last audit step"], mail: "" },
      ],
    },
  };
}

const W = 1180, LH = 140, TOP = 16, LEFTW = 110, BW = 128, BH = 92;
const GAP = (W - LEFTW - 40 - BW) / 4;
const box = s => ({ x: LEFTW + 20 + s.col * GAP, y: TOP + s.lane * LH + (LH - BH) / 2, w: BW, h: BH });

export async function render(ctx) {
  const { view } = ctx;
  setTitle("Workflow", "Settings");
  const admin = M.isAdmin();
  let flow = "audit", sel = null;
  view.className = "view";
  view.innerHTML = `<div class="stack" id="wf-root">
    <div class="row" style="justify-content:space-between">
      <div class="seg" role="group" aria-label="Which workflow"><button type="button" data-flow="audit" aria-pressed="true">Audit</button><button type="button" data-flow="ncr" aria-pressed="false">NCR</button></div>
      <a class="small" href="${link("settings")}">Back to Settings</a></div>
    <div class="wf-l"><section class="panel wf-map"><div class="wf-list" id="wfl"></div><svg id="map" viewBox="0 0 ${W} ${TOP * 2 + LH * 3}" role="img" aria-label="Workflow map"></svg>
      <p class="muted small wf-key"><span><i></i>Moves forward</span><span><i class="d"></i>Goes back</span><span>The numbers are the ${esc(M.def(currentModule()).short)} records now. Click a box or a step.</span></p></section>
      <aside class="panel" id="side" aria-live="polite"></aside></div></div>`;

  const root = view.querySelector("#wf-root");
  const draw = () => {
    const F = data(currentModule())[flow], lanes = LANES[flow], st = Object.fromEntries(F.states.map(s => [s.id, s]));
    let h = `<defs><marker id="wf-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="wf-tip"/></marker></defs>`;
    lanes.forEach((l, i) => { h += `<rect class="wf-lane" x="0" y="${TOP + i * LH + 4}" width="${W}" height="${LH - 8}" rx="10"/><text class="wf-ll" x="14" y="${TOP + i * LH + LH / 2 + 4}">${esc(l)}</text>`; });
    let pills = "";
    F.trans.forEach((t, k) => {
      const a = box(st[t.from]), b = box(st[t.to]); let d, lx, ly;
      if (t.back) {
        const up = a.y > b.y, x1 = a.x + 26, y1 = up ? a.y : a.y + a.h, x2 = b.x + b.w - 26, y2 = up ? b.y + b.h : b.y, my = (y1 + y2) / 2;
        d = `M${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2 + (up ? 2 : -2)}`; lx = x1 + 6; ly = my;
      } else if (a.y === b.y) { const y = a.y + a.h / 2; d = `M${a.x + a.w} ${y} L ${b.x - 2} ${y}`; lx = (a.x + a.w + b.x) / 2; ly = y; }
      else { const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2, mx = (x1 + x2) / 2; d = `M${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2 - 2} ${y2}`; lx = mx; ly = (y1 + y2) / 2; }
      const tw = t.label.length * 6.8 + 20, cls = `wf-tr${t.back ? " back" : ""}${sel === "t" + k ? " sel" : ""}`;
      h += `<g class="${cls}"><path d="${d}" marker-end="url(#wf-ah)"/></g>`;
      pills += `<g class="${cls}" data-t="${k}" tabindex="0" role="button" aria-label="Step: ${esc(t.label)}"><rect class="wf-pill" x="${lx - tw / 2}" y="${ly - 12}" width="${tw}" height="24" rx="12"/><text class="wf-pt" x="${lx}" y="${ly + 4}" text-anchor="middle">${esc(t.label)}</text></g>`;
    });
    h += pills;
    F.states.forEach(s => {
      const b = box(s);
      h += `<g class="wf-st${s.start ? " start" : ""}${s.end ? " end" : ""}${sel === s.id ? " sel" : ""}" data-s="${s.id}" tabindex="0" role="button" aria-label="Stage: ${esc(s.name)}, ${s.n}">
        <rect class="wf-box" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="10"/><rect class="wf-bar" x="${b.x}" y="${b.y + 10}" width="4" height="${b.h - 20}" rx="2"/>
        <text class="wf-nm" x="${b.x + 14}" y="${b.y + 24}">${esc(s.name)}</text>
        <text class="wf-ct" x="${b.x + 14}" y="${b.y + 52}">${s.n}</text>
        ${s.end ? "" : `<text class="wf-sub" x="${b.x + 14}" y="${b.y + 76}">${s.avg ? `avg ${s.avg} d` : ""}</text>`}
        ${s.late ? `<text class="wf-late" x="${b.x + b.w - 12}" y="${b.y + 76}" text-anchor="end">${s.late} late</text>` : ""}</g>`;
    });
    view.querySelector("#map").innerHTML = h;
    // the same stages as a list, for phones
    view.querySelector("#wfl").innerHTML = F.states.map(s => {
      const outs = F.trans.map((t, k) => [t, k]).filter(([t]) => t.from === s.id);
      return `<div class="wf-li"><button type="button" class="wf-lst${sel === s.id ? " sel" : ""}" data-s="${s.id}"><span><b>${esc(s.name)}</b><small>${esc(lanes[s.lane])}</small></span>
        <span class="wf-lnum">${s.n}${s.late ? `<em>${s.late} late</em>` : ""}</span></button>
        ${outs.length ? `<div class="wf-lsteps">${outs.map(([t, k]) => `<button type="button" class="chip${sel === "t" + k ? " on" : ""}" data-t="${k}">${t.back ? "↩ " : "→ "}${esc(t.label)}</button>`).join("")}</div>` : ""}</div>`;
    }).join("");
    side(F);
  };
  const side = F => {
    const el = view.querySelector("#side");
    if (sel == null) {
      const inProg = F.states.filter(s => !s.end).reduce((a, s) => a + s.n, 0), late = F.states.reduce((a, s) => a + s.late, 0), done = F.states.filter(s => s.end).reduce((a, s) => a + s.n, 0);
      el.innerHTML = `<div class="panel-h"><h2>${flow === "audit" ? "Audit" : "NCR"} workflow</h2></div>
        <div class="wf-stats"><div><b>${inProg}</b><span>in progress</span></div><div class="${late ? "bad" : ""}"><b>${late}</b><span>late</span></div><div><b>${done}</b><span>done</span></div></div>
        <p class="muted small">Click a box to see that stage, or a step on an arrow to see who can do it and what it needs.</p>`;
      return;
    }
    if (sel.startsWith("t")) {
      const t = F.trans[+sel.slice(1)], nm = id => F.states.find(x => x.id === id).name;
      el.innerHTML = `<div class="panel-h"><h2>${esc(t.label)}</h2></div><p class="muted small" style="margin-top:-6px">${esc(nm(t.from))} to ${esc(nm(t.to))}${t.back ? ", goes back" : ""}</p>
        <div class="wf-k">Who can do it</div><p>${esc(t.who)}</p>
        <div class="wf-k">Needs first</div><ul class="wf-ul">${t.need.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
        ${t.mail ? `<div class="wf-k">E-mail</div><p>${esc(t.mail)}</p>` : ""}
        <p class="muted small" style="margin-top:12px">The server checks who can do each step, so these can't be changed from here.</p>`;
      return;
    }
    const s = F.states.find(x => x.id === sel), due = M.dueDays();
    el.innerHTML = `<div class="panel-h"><h2>${esc(s.name)}</h2></div>
      <div class="wf-stats"><div><b>${s.n}</b><span>${s.end ? "done" : "here now"}</span></div><div><b>${s.avg || "–"}</b><span>avg days</span></div><div class="${s.late ? "bad" : ""}"><b>${s.late}</b><span>late</span></div></div>
      <div class="wf-k">When is it late</div><p>${esc(s.lateRule)}</p>
      ${s.dueEdit ? `<div class="wf-k" style="margin-top:12px">Days to close a new NCR</div>
        <div class="grid3" style="gap:8px">${["Serious", "Major", "Minor"].map(k => `<label class="fld"><span>${k}</span><input class="inp" type="number" min="1" max="365" data-due="${k}" value="${due[k]}" ${admin ? "" : "disabled"}></label>`).join("")}</div>
        <p class="muted small" style="margin-top:6px">The procedure says ${M.DUE_DAYS.Serious}, ${M.DUE_DAYS.Major} and ${M.DUE_DAYS.Minor}. A change applies to NCRs made after it. Old NCRs keep their deadline.</p>
        ${admin ? `<div class="row" style="gap:8px;margin-top:10px"><button class="btn primary sm" type="button" id="due-save">Save</button><button class="btn ghost sm" type="button" id="due-reset">Back to the procedure</button></div>` : ""}` : ""}`;
  };
  const pick = id => { sel = sel === id ? null : id; draw(); };
  root.addEventListener("click", async e => {
    const f = e.target.closest("[data-flow]");
    if (f) { flow = f.dataset.flow; sel = null; view.querySelectorAll("[data-flow]").forEach(b => b.setAttribute("aria-pressed", b === f)); draw(); return; }
    const g = e.target.closest("[data-s],[data-t]");
    if (g) { pick(g.dataset.s || "t" + g.dataset.t); return; }
    if (e.target.closest("#due-save")) {
      const v = {}; let bad = "";
      view.querySelectorAll("[data-due]").forEach(i => { const n = Math.round(Number(i.value)); if (!(n >= 1 && n <= 365)) bad = i.dataset.due; v[i.dataset.due] = n; });
      if (bad) { toast(`${bad}: write a number of days from 1 to 365.`, "error"); return; }
      await S.saveSettings({ dueDays: v }); toast("Saved. New NCRs use these days.", "ok"); draw(); return;
    }
    if (e.target.closest("#due-reset")) { await S.saveSettings({ dueDays: null }); toast("Back to the procedure days.", "ok"); draw(); }
  });
  root.addEventListener("keydown", e => {
    const g = e.target.closest && e.target.closest("[data-s],[data-t]");
    if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(g.dataset.s || "t" + g.dataset.t); }
  });
  draw();
}
