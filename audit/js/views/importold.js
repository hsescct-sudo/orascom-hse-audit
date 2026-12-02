// Add old HSE Audits: upload the F-HSE-078 Excel reports used before the system, one or many at once.
// Each file becomes an approved audit with the score written on its report, its NCRs (closed),
// its good practice and every photo, so the dashboard shows the real history.
import * as S from "../store.js";
import * as M from "../model.js";
import { setTitle, setActions, link } from "../app.js";
import { esc, toast, fmtDate, todayISO, addDays, shrinkImage, ensureExcelJS, ensureJSZip } from "../ui.js";
import { collectImages, loadWorkbook } from "../importer.js";
import { isOldHSE, parseOldHSE } from "../oldaudit.js";
import { fmtScore } from "../scoring.js";

const norm = s => String(s || "").toLowerCase().replace(/\bproject\b|[^a-z0-9؀-ۿ]+/g, " ").replace(/\s+/g, " ").trim();
function guessProject(name) {
  const n = norm(name); if (!n) return "";
  const list = M.projects();
  const exact = list.find(p => norm(p.name) === n); if (exact) return exact.id;
  const words = n.split(" ").filter(w => w.length > 2);
  let best = null, bestHits = 0;
  for (const p of list) { const pn = norm(p.name); const hits = words.filter(w => pn.includes(w)).length; if (hits > bestHits) { best = p; bestHits = hits; } }
  return best && bestHits >= Math.min(2, words.length) ? best.id : "";
}
const isMe = (o, me) => !!me && (o.auditors || []).some(x => String(x.name || "").trim().toLowerCase() === String(me.name || "").trim().toLowerCase());

export async function render(ctx) {
  const { module: mod, def: d, view } = ctx;
  setTitle("Add old audits", d.name);
  setActions("");
  if (!M.isAdmin()) { view.innerHTML = `<div class="panel"><p>Only an administrator can add old audits.</p></div>`; return; }
  const me = M.me();
  let files = []; // { name, ok, why, o, project_id, date, use, thumbs }
  view.innerHTML = `<div class="stack" id="old-root">
    <section class="panel" style="max-width:820px">
      <p class="muted" style="margin-top:0">Upload the HSE Audit reports made before the system, on the ${esc(d.formRef)} Excel form (.xlsm or .xlsx). You can choose many files at once. Nothing is saved until you check them and press Add.</p>
      <label class="drop" id="drop"><input type="file" id="o-file" accept=".xlsx,.xlsm" multiple><b>Choose the Excel reports</b><span class="muted small">or drop them here</span></label>
      <ul class="muted small" style="margin:10px 0 0;padding-left:18px">
        <li>The score is kept as written on the report page.</li>
        <li>The NCRs come in closed, with their photos. Good practice and general view photos come in too.</li>
        <li>Item ratings come from the grading sheet when it belongs to the same audit.</li>
      </ul>
    </section>
    <div id="list" class="stack"></div></div>`;
  const root = view.querySelector("#old-root");
  const drop = root.querySelector("#drop");
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove("over")));
  drop.addEventListener("drop", e => { e.preventDefault(); readAll([...e.dataTransfer.files]); });
  root.querySelector("#o-file").addEventListener("change", e => { readAll([...e.target.files]); e.target.value = ""; });

  async function readAll(list) {
    if (!list.length) return;
    const box = root.querySelector("#list");
    box.innerHTML = `<section class="panel"><p>Reading ${list.length} file${list.length === 1 ? "" : "s"}…</p></section>`;
    const [ExcelJS, JSZip] = await Promise.all([ensureExcelJS(), ensureJSZip()]);
    for (const f of list) {
      const item = { name: f.name, ok: false, why: "", o: null, project_id: "", date: "", use: false, thumbs: [] };
      try {
        if (!/\.xls[xm]$/i.test(f.name)) throw new Error("Not an .xlsx or .xlsm file.");
        const buf = await f.arrayBuffer();
        const { wb, buf: fixed } = await loadWorkbook(ExcelJS, JSZip, buf);
        if (!isOldHSE(wb)) throw new Error(`This is not an ${d.formRef} HSE Audit report.`);
        const zip = JSZip ? await JSZip.loadAsync(fixed) : null;
        const images = await collectImages(wb, zip);
        item.o = parseOldHSE(wb, images);
        item.project_id = guessProject(item.o.project);
        item.date = item.o.date;
        item.ok = item.o.score != null;
        if (!item.ok) item.why = "No score on the report page.";
        const dup = item.project_id && item.date && M.audits(mod).find(a => a.project_id === item.project_id && a.date === item.date);
        item.dup = dup ? dup.ref : "";
        item.mine = isMe(item.o, me);
        item.use = item.ok && !item.dup && !item.mine;
        const pics = [...item.o.general, ...item.o.ncrs.flatMap(n => n.photos), ...item.o.goods.flatMap(g => g.photos)];
        item.thumbs = pics.slice(0, 8).map(p => URL.createObjectURL(new Blob([p.buffer], { type: "image/" + (p.ext === "png" ? "png" : "jpeg") })));
      } catch (e) { item.why = e.message || String(e); }
      files.push(item);
    }
    draw();
  }

  const photoCount = o => o.general.length + o.ncrs.reduce((a, n) => a + n.photos.length, 0) + o.goods.reduce((a, g) => a + g.photos.length, 0);
  function card(f, i) {
    if (!f.o) return `<section class="panel"><div class="panel-h"><h2>${esc(f.name)}</h2></div><p class="err">${esc(f.why)}</p></section>`;
    const o = f.o, sev = s => o.ncrs.filter(n => n.severity === s).length;
    const blocked = !f.ok ? f.why : f.mine ? "You are named as an auditor on this one, so another administrator has to add it." : "";
    return `<section class="panel old-card" data-i="${i}">
      <div class="panel-h"><h2>${esc(o.project || f.name)}</h2><span class="muted small">${esc(f.name)}</span></div>
      <div class="grid3">
        <label class="fld"><span>Project in the system</span><select data-k="project_id"><option value="">Choose the project</option>${M.projects().map(p => `<option value="${esc(p.id)}" ${p.id === f.project_id ? "selected" : ""}>${esc(p.code)}, ${esc(p.name)}</option>`).join("")}</select></label>
        <label class="fld"><span>Audit date</span><input class="inp" type="date" data-k="date" value="${esc(f.date)}" max="${todayISO()}"></label>
        <div class="fld"><span>Score on the report</span><b class="old-score">${fmtScore(o.score)}</b></div>
      </div>
      <div class="old-facts">
        <span><b>${o.ncrs.length}</b> NCRs (${sev("Serious")} serious, ${sev("Major")} major, ${sev("Minor")} minor)</span>
        <span><b>${o.goods.length}</b> good practice</span>
        <span><b>${photoCount(o)}</b> photos</span>
        <span><b>${o.attendees.length}</b> attendees</span>
        <span>Auditor: ${esc(o.auditors.map(a => a.name).join(", ") || "–")}</span>
        <span>Item ratings: ${Object.keys(o.ratings).length ? "yes" : "no"}</span>
      </div>
      ${f.thumbs.length ? `<div class="old-thumbs">${f.thumbs.map(u => `<img src="${u}" alt="">`).join("")}</div>` : ""}
      ${o.warnings.map(w => `<p class="old-warn">${esc(w)}</p>`).join("")}
      ${f.dup ? `<p class="old-warn">This project already has an audit on ${esc(fmtDate(f.date))} (${esc(f.dup)}). Left out so it isn't added twice.</p>` : ""}
      ${!f.project_id ? `<p class="old-warn">Choose the project. If it isn't on the list, add it in <a href="${link("projects")}">Projects</a> first.</p>` : ""}
      ${blocked ? `<p class="err">${esc(blocked)}</p>` : `<label class="tick"><input type="checkbox" data-k="use" ${f.use ? "checked" : ""}>Add this audit</label>`}
    </section>`;
  }
  function draw() {
    const box = root.querySelector("#list");
    const ready = files.filter(f => f.use && f.ok && f.project_id && f.date && !f.mine);
    box.innerHTML = files.map(card).join("") + (files.length ? `<section class="panel row" style="justify-content:space-between">
      <span class="muted">${ready.length} of ${files.length} ready to add</span>
      <span class="row" style="gap:8px"><button class="btn ghost" type="button" id="o-clear">Clear the list</button><button class="btn primary" type="button" id="o-go" ${ready.length ? "" : "disabled"}>Add ${ready.length} audit${ready.length === 1 ? "" : "s"}</button></span></section>` : "");
  }
  root.addEventListener("change", e => {
    const c = e.target.closest(".old-card"); if (!c) return;
    const f = files[+c.dataset.i], k = e.target.dataset.k; if (!k) return;
    f[k] = k === "use" ? e.target.checked : e.target.value;
    if (k === "project_id" || k === "date") {
      const dup = f.project_id && f.date && M.audits(mod).find(a => a.project_id === f.project_id && a.date === f.date);
      f.dup = dup ? dup.ref : ""; if (f.dup) f.use = false; else if (f.ok && !f.mine && k === "project_id" && f.project_id) f.use = true;
    }
    draw();
  });
  root.addEventListener("click", async e => {
    if (e.target.closest("#o-clear")) { files.forEach(f => f.thumbs.forEach(u => URL.revokeObjectURL(u))); files = []; draw(); return; }
    if (e.target.closest("#o-go")) await addAll(e.target.closest("#o-go"));
  });

  async function addAll(btn) {
    btn.disabled = true;
    const list = files.filter(f => f.use && f.ok && f.project_id && f.date && !f.mine);
    const done = [];
    let photoFail = 0;
    for (let k = 0; k < list.length; k++) {
      const f = list[k], o = f.o, proj = M.project(f.project_id), date = f.date;
      const label = `Audit ${k + 1} of ${list.length}`;
      const putPics = async pics => { const ids = []; for (const p of pics) { try { ids.push(await S.putPhoto(await shrinkImage(new Blob([p.buffer], { type: "image/" + (p.ext === "png" ? "png" : "jpeg") })))); } catch (x) { photoFail++; } } return ids; };
      try {
        btn.textContent = `${label}: photos…`;
        const number = /^\d+$/.test(o.number) ? +o.number : M.nextAuditNumber(mod, proj.id);
        const lead = M.auditors().find(m => o.auditors.some(x => String(x.name).trim().toLowerCase() === String(m.name).trim().toLowerCase()));
        const general = await putPics(o.general);
        const at = `${date}T12:00:00.000Z`;
        const sev = o.ncrs.reduce((a, n) => (a[n.severity] = (a[n.severity] || 0) + 1, a), {});
        const audit = {
          id: S.uid("aud"), kind: "audit", module: mod, project_id: proj.id, plan_id: "", ref: M.auditRef(d, proj, number), number, date,
          status: "approved", lead_id: lead ? lead.id : "", team_ids: lead ? [lead.id] : [], created_by: me.id,
          auditors: o.auditors.length ? o.auditors : [{ name: "", position: "" }], attendees: o.attendees,
          manpower: o.manpower === "" ? "" : o.manpower, completion: o.completion === "" ? "" : o.completion,
          opening: o.opening, siteTour: o.siteTour, closeMeeting: o.closeMeeting, summary: "",
          ratings: o.ratings, notes: {}, photos: general, carry: [], equipment: [],
          fixed_score: o.score, prev_score_report: o.prevScore, last_closed_report: o.lastClosed,
          source: "old-report", file_name: f.name, form_rev: o.formRev,
          approved_at: at, approved_by: "", score_snapshot: { total: o.score, base: null, grade: null },
          sent: { date, by: "Original report", to: "", ref: "Sent before the system" },
          history: [{ at: new Date().toISOString(), by: me.name, what: `Added from the original report (${f.name}) at ${fmtScore(o.score)}. ${o.ncrs.length} NCRs: ${Object.entries(sev).map(([s, n]) => `${n} ${s.toLowerCase()}`).join(", ") || "none"}.` }],
        };
        await S.put(audit);
        for (let i = 0; i < o.ncrs.length; i++) {
          const n = o.ncrs[i];
          btn.textContent = `${label}: NCR ${i + 1} of ${o.ncrs.length}…`;
          const photos = await putPics(n.photos);
          const seq = i + 1;
          await S.put({
            id: S.uid("ncr"), kind: "ncr", module: mod, audit_id: audit.id, project_id: proj.id, seq, ref: `${audit.ref}-${String(seq).padStart(2, "0")}`, date,
            severity: n.severity, repeated: false, classification: "", item_id: "", clause: d.ncrClause, requirement: d.ncrRequirement,
            description: n.description || "(no description in the report)", location: "", root_causes: [], other_cause: "",
            action_required: "As in the original report.", photos, responsible_name: n.responsible, responsible_position: "",
            due_date: n.deadline || addDays(date, M.dueDays()[n.severity] || 14),
            status: "Closed", ca_text: "Closed before the system. Added from the original report.", ca_photos: [], ca_date: n.deadline || date,
            followup_name: "Original report", followup_position: "", followup_date: date, comments: n.ref ? `Reference in the report: ${n.ref}` : "", source: "old-report",
          });
        }
        for (let i = 0; i < o.goods.length; i++) {
          const g = o.goods[i];
          btn.textContent = `${label}: good practice ${i + 1} of ${o.goods.length}…`;
          const photos = await putPics(g.photos);
          await S.put({ id: S.uid("gp"), kind: "good", module: mod, audit_id: audit.id, project_id: proj.id, date, subject: g.text.split(/\s+/).slice(0, 6).join(" "), classification: "", example: g.text, photos, source: "old-report" });
        }
        done.push(audit);
        f.use = false; f.dup = audit.ref;
      } catch (x) { console.warn(x); f.why = x.message; toast(`${f.name}: ${x.message}`, "error"); }
    }
    draw();
    const box = root.querySelector("#list");
    box.insertAdjacentHTML("afterbegin", `<section class="panel" style="border-color:#bfe3cd;background:#f1faf4"><div class="panel-h"><h2>${done.length} audit${done.length === 1 ? "" : "s"} added</h2></div>
      ${photoFail ? `<p class="err">${photoFail} photo${photoFail === 1 ? "" : "s"} could not be read.</p>` : ""}
      <ul style="margin:0;padding-left:18px">${done.map(a => `<li><a href="${link("audit", a.id)}">${esc(a.ref)}</a>, ${esc(M.project(a.project_id).name)}, ${esc(fmtDate(a.date))}, ${fmtScore(a.fixed_score)}</li>`).join("")}</ul>
      <p class="muted small" style="margin-bottom:0">They sync to the server in the background. Keep this page open until the sync dot is green.</p></section>`);
    toast(`${done.length} audit${done.length === 1 ? "" : "s"} added.`, "ok");
  }
}
