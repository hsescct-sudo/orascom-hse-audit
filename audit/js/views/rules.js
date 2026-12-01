// Settings, Rules: build IF / ELSE rules from blocks, try them, and show the result on the audit or NCR page.
import * as S from "../store.js";
import * as M from "../model.js";
import * as R from "../rules.js";
import { setTitle, link } from "../app.js";
import { esc, toast, confirmBox } from "../ui.js";

export async function render(ctx) {
  const { view } = ctx;
  setTitle("Rules", "Settings");
  const admin = M.isAdmin();
  let list = R.rules();
  let cur = list.length ? 0 : -1, sel = -1, dirty = false;
  const tryVals = { audit: { score: 78, serious: 0, major: 2, minor: 5, repeated: 0, ncrs: 7, days: 4 }, ncr: { severity: "Major", daysopen: 12, dayslate: 5, repeated: 0 } };
  view.className = "view";
  view.innerHTML = `<div class="rules-l" id="rules-root">
    <nav class="panel rl-list" aria-label="Rules"><div class="panel-h"><h2>Rules</h2></div><div id="rl"></div>
      ${admin ? `<div class="stack" style="gap:8px;margin-top:10px"><button class="btn" type="button" id="new">New rule</button>${list.length ? "" : `<button class="btn ghost" type="button" id="ex">Add the examples</button>`}</div>` : ""}
      <p class="muted small" style="margin-top:12px">A rule shows its answer on the page it is used in. It doesn't change the score or any record.</p>
      <a class="small" href="${link("settings")}">Back to Settings</a></nav>
    <section class="panel" id="ed"></section></div>`;

  const root = view.querySelector("#rules-root");
  const drawList = () => {
    view.querySelector("#rl").innerHTML = list.length
      ? list.map((r, i) => `<button type="button" class="rl-i" data-i="${i}" aria-current="${i === cur}">${esc(r.name)}<small>${esc(R.WHERE[r.on])}${r.off ? ", off" : ""}</small></button>`).join("")
      : `<p class="muted small">No rules yet.</p>`;
  };
  const tokHTML = (r, t, i) => {
    const c = `tk ${t.k}${i === sel ? " sel" : ""}`;
    const w = (v, min) => Math.max(min, String(v).length + 2);
    if (t.k === "var") return `<span class="${c}" data-i="${i}" tabindex="0">${esc((R.fieldOf(r.on, t.v) || {}).label || t.v)}</span>`;
    if (t.k === "num") return `<span class="${c}" data-i="${i}"><input type="number" data-e="${i}" style="width:${w(t.v, 4)}ch" value="${esc(t.v)}" aria-label="Number" ${admin ? "" : "disabled"}></span>`;
    if (t.k === "txt") return `<span class="${c}" data-i="${i}">"<input type="text" data-e="${i}" maxlength="60" style="width:${w(t.v, 6)}ch" value="${esc(t.v)}" aria-label="Text" ${admin ? "" : "disabled"}>"</span>`;
    return `<span class="${c}" data-i="${i}" tabindex="0">${esc(t.v)}</span>`;
  };
  const drawBox = () => { const r = list[cur]; view.querySelector("#box").innerHTML = r.toks.length ? r.toks.map((t, i) => tokHTML(r, t, i)).join("") : `<span class="muted small">Click blocks above to build the rule.</span>`; };
  const drawTry = () => {
    const r = list[cur], used = new Set(r.toks.filter(t => t.k === "var").map(t => t.v));
    const fields = R.FIELDS[r.on].filter(f => used.has(f.id)), v = tryVals[r.on];
    const recent = r.on === "audit" ? M.audits(ctx.module).filter(M.finished).slice(0, 15) : M.ncrs(ctx.module).filter(n => n.status !== "Closed").slice(0, 15);
    view.querySelector("#tin").innerHTML = (fields.length ? fields.map(f => f.text
      ? `<label class="fld"><span>${esc(f.label)}</span><select data-t="${f.id}">${f.options.map(o => `<option ${o === v[f.id] ? "selected" : ""}>${o}</option>`).join("")}</select></label>`
      : `<label class="fld"><span>${esc(f.label)}</span><input class="inp" type="number" data-t="${f.id}" value="${esc(v[f.id])}"></label>`).join("") : `<p class="muted small">This rule uses no fields yet.</p>`)
      + (recent.length ? `<label class="fld"><span>Or take the numbers of</span><select id="real"><option value="">Choose ${r.on === "audit" ? "an audit" : "an NCR"}</option>${recent.map(x => `<option value="${esc(x.id)}">${esc(x.ref || x.id)}</option>`).join("")}</select></label>` : "");
    run();
  };
  const run = () => {
    const r = list[cur], res = R.evaluate(r.toks, tryVals[r.on]);
    const out = view.querySelector("#out"), err = view.querySelector("#err");
    const text = res.error ? "–" : R.show(res.value);
    out.textContent = text; out.className = `rl-out ${res.error ? "" : R.colourOf(text)}`;
    err.textContent = r.toks.length ? (res.error || "") : "";
  };
  const drawEd = () => {
    const ed = view.querySelector("#ed");
    if (cur < 0) { ed.innerHTML = `<div class="empty"><h3>No rule chosen</h3><p>${admin ? "Make a new rule, or add the examples to start from." : "There are no rules yet."}</p></div>`; return; }
    const r = list[cur];
    ed.innerHTML = `<div class="grid3" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)">
        <label class="fld"><span>Rule name</span><input class="inp" id="nm" maxlength="60" value="${esc(r.name)}" ${admin ? "" : "disabled"}></label>
        <label class="fld"><span>Shown on</span><select id="on" ${admin ? "" : "disabled"}>${Object.entries(R.WHERE).map(([k, l]) => `<option value="${k}" ${k === r.on ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
      ${admin ? `<div class="lbl">Fields</div><div class="pal">${R.FIELDS[r.on].map(f => `<button type="button" class="tk var" data-add="var" data-v="${f.id}">${esc(f.label)}</button>`).join("")}</div>
      <div class="lbl">Blocks</div><div class="pal">${R.BLOCKS.map(([k, v]) => `<button type="button" class="tk ${k}" data-add="${k}" data-v="${esc(v)}">${esc(v)}</button>`).join("")}</div>` : ""}
      <div class="lbl">Rule</div><div class="rl-box" id="box" aria-live="polite"></div>
      ${admin ? `<div class="row" style="justify-content:space-between;margin-top:8px"><span class="muted small">Click a block to add it. Click a block in the rule to pick it: new blocks go after it.</span>
        <span class="row" style="gap:8px"><button class="btn sm" type="button" id="del">Remove block</button><button class="btn sm ghost" type="button" id="clr">Clear</button></span></div>` : ""}
      <p class="small" id="err" style="color:var(--g-red);min-height:20px;margin-top:6px"></p>
      <div class="rl-try"><h3>Try it</h3><div class="grid3" id="tin"></div>
        <div class="row" style="margin-top:10px"><span class="muted">Answer</span><span class="rl-out" id="out">–</span></div></div>
      ${admin ? `<div class="row" style="justify-content:flex-end;gap:8px;margin-top:16px;border-top:1px solid var(--line-soft);padding-top:14px">
        <label class="tick" style="margin-right:auto"><input type="checkbox" id="off" ${r.off ? "checked" : ""}>Switched off</label>
        <button class="btn ghost" type="button" id="rm">Delete rule</button><button class="btn primary" type="button" id="save">Save</button></div>` : ""}`;
    drawBox(); drawTry();
  };
  const drawAll = () => { drawList(); drawEd(); };
  const mark = () => { dirty = true; };

  root.addEventListener("click", async e => {
    const it = e.target.closest(".rl-i");
    if (it) {
      if (dirty && !(await confirmBox("The changes to this rule are not saved.", { title: "Leave without saving?", ok: "Leave" }))) return;
      if (dirty) { list = R.rules(); dirty = false; }
      cur = +it.dataset.i; sel = -1; drawAll(); return;
    }
    if (!admin) return;
    const a = e.target.closest("[data-add]");
    if (a) {
      const r = list[cur], k = a.dataset.add, v = a.dataset.v;
      const ins = k === "par" ? [{ k: "par", v: "(" }, { k: "par", v: ")" }] : [k === "num" ? { k, v: "0" } : k === "txt" ? { k, v: "" } : { k, v }];
      const at = sel >= 0 ? sel + 1 : r.toks.length;
      r.toks.splice(at, 0, ...ins);
      sel = k === "par" ? at : at + ins.length - 1;
      mark(); drawBox(); drawTry();
      const f = view.querySelector(`#box [data-e="${sel}"]`); if (f) f.select();
      return;
    }
    const t = e.target.closest("#box .tk");
    if (t && e.target.tagName !== "INPUT") { const i = +t.dataset.i; sel = sel === i ? -1 : i; drawBox(); return; }
    if (e.target.closest("#del")) { if (sel < 0) { toast("Click a block in the rule first."); return; } list[cur].toks.splice(sel, 1); sel = Math.min(sel, list[cur].toks.length - 1); mark(); drawBox(); drawTry(); return; }
    if (e.target.closest("#clr")) { list[cur].toks = []; sel = -1; mark(); drawBox(); drawTry(); return; }
    if (e.target.closest("#new")) { list.push(R.cleanRule({ name: "New rule", on: "audit", toks: [] })); cur = list.length - 1; sel = -1; mark(); drawAll(); view.querySelector("#nm").select(); return; }
    if (e.target.closest("#ex")) { list = [...list, ...R.EXAMPLES()]; await R.saveRules(list); list = R.rules(); cur = 0; dirty = false; toast("Examples added. Change them to fit.", "ok"); e.target.remove(); drawAll(); return; }
    if (e.target.closest("#rm")) {
      if (!(await confirmBox(`Delete the rule "${list[cur].name}"?`, { title: "Delete rule", ok: "Delete", danger: true }))) return;
      const saved = R.rules().filter(x => x.id !== list[cur].id); await R.saveRules(saved); list = R.rules(); cur = list.length ? 0 : -1; dirty = false; toast("Rule deleted.", "ok"); drawAll(); return;
    }
    if (e.target.closest("#save")) {
      const r = list[cur], res = R.evaluate(r.toks, tryVals[r.on]);
      if (r.toks.length && res.error && res.error !== "No value yet") { toast("Fix the rule first: " + res.error, "error"); return; }
      const saved = R.rules(); const i = saved.findIndex(x => x.id === r.id);
      if (i >= 0) saved[i] = r; else saved.push(r);
      await R.saveRules(saved); list = R.rules(); cur = Math.max(0, list.findIndex(x => x.id === r.id)); dirty = false;
      toast("Rule saved.", "ok"); drawList();
    }
  });
  root.addEventListener("input", e => {
    const i = e.target.dataset.e;
    if (i !== undefined && cur >= 0) { list[cur].toks[i].v = e.target.value; e.target.style.width = Math.max(e.target.type === "text" ? 6 : 4, e.target.value.length + 2) + "ch"; mark(); run(); return; }
    const f = e.target.dataset.t;
    if (f) { const r = list[cur]; const fd = R.fieldOf(r.on, f); tryVals[r.on][f] = fd && fd.text ? e.target.value : (e.target.value === "" ? null : Number(e.target.value)); run(); return; }
    if (e.target.id === "nm") { list[cur].name = e.target.value; mark(); drawList(); }
  });
  root.addEventListener("change", e => {
    if (e.target.id === "on") { const r = list[cur]; r.on = e.target.value; r.toks = r.toks.filter(t => t.k !== "var" || R.fieldOf(r.on, t.v)); sel = -1; mark(); drawAll(); }
    if (e.target.id === "off") { list[cur].off = e.target.checked; mark(); drawList(); }
    if (e.target.id === "real" && e.target.value) {
      const d = S.get(e.target.value); const r = list[cur];
      if (d) { tryVals[r.on] = r.on === "audit" ? R.auditVals(d) : R.ncrVals(d); drawTry(); }
    }
  });
  root.addEventListener("focusin", e => {
    const i = e.target.dataset.e;
    if (i !== undefined && sel !== +i) { sel = +i; view.querySelectorAll("#box .tk").forEach((c, j) => c.classList.toggle("sel", j === sel)); }
  });
  root.addEventListener("keydown", e => {
    if (!admin || sel < 0 || e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if ((e.key === "Delete" || e.key === "Backspace") && e.target.closest("#box")) { e.preventDefault(); view.querySelector("#del").click(); }
  });
  drawAll();
}
