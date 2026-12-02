// Dashboard for one audit type. Full and Lifting never mix.
// Everything on it can be clicked through to the audits or NCRs behind the number,
// the filters at the top drive every panel, and a second period or project can be laid beside it.
import * as M from "../model.js";
import { setTitle, link, go } from "../app.js";
import { tag, mtag, chart, watchResize, axisStyle, gradeColor, projectOptions, monthName } from "../components.js";
import { esc, todayISO, COLORS, pct, dialog, fmtDate } from "../ui.js";
import { GRADES } from "../templates.js";
import { fmtScore } from "../scoring.js";

const FKEY = "oc-audit-dash-filters";
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const PERIODS = [["", "Whole year"], ["q1", "Jan to Mar"], ["q2", "Apr to Jun"], ["q3", "Jul to Sep"], ["q4", "Oct to Dec"], ...MONTHS.map(m => ["m" + m, monthName(m)])];
const monthsOf = per => (!per ? MONTHS : per[0] === "q" ? [1, 2, 3].map(k => (+per[1] - 1) * 3 + k) : [+per.slice(1)]);
const still = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };

// All the numbers for one scope: a year, some months, some projects.
function stats(mod, def, { year, months, projIds }, today) {
  const inM = d => months.includes(+String(d).slice(5, 7));
  const audits = M.audits(mod).filter(a => M.finished(a) && projIds.has(a.project_id) && +a.date.slice(0, 4) === year && inM(a.date));
  const scored = audits.map(a => ({ a, s: M.score(a) })).filter(x => x.s.total != null);
  const plan = M.plans(mod).filter(p => p.year === year && projIds.has(p.project_id) && months.includes(p.month));
  const ncrs = M.ncrs(mod).filter(n => projIds.has(n.project_id) && +String(n.date).slice(0, 4) === year && inM(n.date));
  const st = n => M.ncrState(n, today);
  const closed = ncrs.filter(n => n.status === "Closed");
  const latest = new Map();
  for (const x of scored.slice().sort((p, q) => p.a.date.localeCompare(q.a.date))) latest.set(x.a.project_id, x);
  const avg = scored.length ? scored.reduce((t, x) => t + x.s.total, 0) / scored.length : null;
  return {
    audits, scored, plan, ncrs, latest, avg,
    planDone: plan.filter(p => M.planStatus(p, today) === "done").length,
    planOver: plan.filter(p => M.planStatus(p, today) === "overdue").length,
    open: ncrs.filter(n => ["open", "overdue"].includes(st(n))), overdue: ncrs.filter(n => st(n) === "overdue"),
    serious: ncrs.filter(n => n.severity === "Serious"), review: ncrs.filter(n => st(n) === "review"),
    unsent: audits.filter(a => M.sendOverdue(a, today)), closed, onTime: closed.filter(n => M.onTime(n) === true).length,
    mAvg: MONTHS.map(m => { const l = scored.filter(x => +x.a.date.slice(5, 7) === m); return l.length ? Math.round(l.reduce((t, x) => t + x.s.total, 0) / l.length * 10) / 10 : null; }),
    mCnt: MONTHS.map(m => scored.filter(x => +x.a.date.slice(5, 7) === m).length),
  };
}

export async function render(ctx) {
  const { module: mod, def, view } = ctx;
  setTitle("Dashboard", `${def.name}, ${def.formRef}`);
  const today = todayISO();
  const years = [...new Set([+today.slice(0, 4), ...M.audits(mod).map(a => +a.date.slice(0, 4)), ...M.plans(mod).map(p => p.year)])].sort((a, b) => b - a);
  let f = {}; try { f = JSON.parse(localStorage.getItem(FKEY) || "{}"); } catch (e) { /* none */ }
  const defYear = years.includes(+today.slice(0, 4)) ? +today.slice(0, 4) : years[0];
  const clean = x => ({ year: years.includes(+x.year) ? +x.year : defYear, per: PERIODS.some(p => p[0] === x.per) ? x.per : "", country: x.country || "", project: x.project || "", cmp: x.cmp || "" });
  f = clean(f);
  const countries = [...new Set(M.projects().map(p => p.country))].sort();

  view.innerHTML = `<div id="dash-root">
    <div class="filters dash-filters">
      <select id="f-year" aria-label="Year">${years.map(y => `<option ${y === f.year ? "selected" : ""}>${y}</option>`).join("")}</select>
      <select id="f-per" aria-label="Period">${PERIODS.map(([v, l]) => `<option value="${v}" ${v === f.per ? "selected" : ""}>${l}</option>`).join("")}</select>
      <select id="f-country" aria-label="Country"><option value="">All countries</option>${countries.map(c => `<option ${c === f.country ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <select id="f-project" aria-label="Project">${projectOptions(f.project)}</select>
      <label class="cmp-sel"><span>Compare with</span><select id="f-cmp" aria-label="Compare with"></select></label>
      <button class="btn sm ghost" type="button" id="f-reset">Reset</button>
    </div>
    <div class="dash" id="dash"></div></div>`;
  const root = view.querySelector("#dash-root");
  const fillCmp = () => {
    const opts = [["", "Nothing"], ["prev", `The same period in ${f.year - 1}`], ...M.projects().filter(p => p.id !== f.project && (!f.country || p.country === f.country)).map(p => ["p:" + p.id, `${p.code}, ${p.name}`])];
    if (!opts.some(o => o[0] === f.cmp)) f.cmp = "";
    root.querySelector("#f-cmp").innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}" ${v === f.cmp ? "selected" : ""}>${esc(l)}</option>`).join("");
  };
  fillCmp();
  const save = () => { try { localStorage.setItem(FKEY, JSON.stringify(f)); } catch (e) { /* ignore */ } };
  root.querySelector(".dash-filters").addEventListener("change", () => {
    f = clean({ year: root.querySelector("#f-year").value, per: root.querySelector("#f-per").value, country: root.querySelector("#f-country").value, project: root.querySelector("#f-project").value, cmp: root.querySelector("#f-cmp").value });
    fillCmp(); save(); draw();
  });
  root.querySelector("#f-reset").addEventListener("click", () => {
    f = clean({}); ["year", "per", "country", "project"].forEach(k => { const el = root.querySelector("#f-" + k); el.value = k === "year" ? f.year : ""; });
    fillCmp(); save(); draw();
  });

  // links behind the numbers
  const q = o => "?" + Object.entries(o).filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const oneMonth = () => (f.per && f.per[0] === "m" ? f.per.slice(1) : "");
  const toNcrs = (o = {}) => go(link("ncrs") + q({ year: f.year, project: f.project, month: oneMonth(), ...o }));
  const toAudits = (o = {}) => go(link("audits") + q({ year: f.year, project: f.project, month: oneMonth(), ...o }));

  let disposeCharts = () => {};
  async function draw() {
    disposeCharts();
    const inScope = p => (!f.country || p.country === f.country) && (!f.project || p.id === f.project);
    const months = monthsOf(f.per);
    const projIds = new Set(M.projects().filter(inScope).map(p => p.id));
    const A = stats(mod, def, { year: f.year, months, projIds }, today);
    let B = null, bName = "";
    if (f.cmp === "prev") { B = stats(mod, def, { year: f.year - 1, months, projIds }, today); bName = String(f.year - 1); }
    else if (f.cmp.startsWith("p:")) { const p = M.project(f.cmp.slice(2)); B = stats(mod, def, { year: f.year, months, projIds: new Set([p.id]) }, today); bName = p.code; }
    if (B) B.empty = !B.audits.length && !B.ncrs.length && !B.plan.length;
    const aName = f.cmp.startsWith("p:") ? (f.project ? M.project(f.project).code : "Selection") : String(f.year);

    const byGrade = Object.fromEntries(GRADES.map(g => [g.code, 0]));
    for (const x of A.latest.values()) byGrade[x.s.grade.code]++;
    const nProj = A.latest.size;
    const dash = root.querySelector("#dash");
    if (!A.audits.length && !A.plan.length && !(B && B.audits.length)) {
      dash.innerHTML = `<div class="panel span-12 empty"><h3>No ${esc(def.short)} audits in this period yet</h3><p>Change the filters, start from the audit plan, or start an audit on any project.</p><a class="btn primary" href="${link("plan")}">Open the audit plan</a></div>`;
      return;
    }
    // a change against the comparison: up is good for scores, down is good for problems
    const delta = (a, b, { goodUp = true, unit = "", digits = 0 } = {}) => {
      if (!B || B.empty || a == null || b == null) return "";
      const d = a - b; if (Math.abs(d) < (digits ? 0.05 : 0.5)) return `<span class="dl same">same as ${esc(bName)}</span>`;
      const good = goodUp ? d > 0 : d < 0;
      return `<span class="dl ${good ? "up" : "down"}">${d > 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(digits)}${unit} vs ${esc(bName)}</span>`;
    };
    const kpi = (val, label, go, { alert = false, suffix = "", bv = null, goodUp = false, extra = "" } = {}) =>
      `<button type="button" class="kpi ${alert ? "alert" : ""}" data-go="${esc(go)}"><div class="k-v num"><span data-count="${val == null ? "" : val}">${val == null ? "–" : val}</span>${suffix ? `<small>${suffix}</small>` : ""}</div><div class="k-l">${label}</div>${extra}${delta(val, bv, { goodUp })}</button>`;
    const onTimeA = A.closed.length ? pct(A.onTime, A.closed.length) : null, onTimeB = B && B.closed.length ? pct(B.onTime, B.closed.length) : null;
    const weakest = weakItems(def, A.scored), weakB = B ? weakItems(def, B.scored, 99) : [];
    dash.innerHTML = `
      <section class="panel hero span-7" aria-label="Company score">
        ${tag(A.avg, { size: "xl", white: true, sub: A.scored.length ? `${A.scored.length} audit${A.scored.length > 1 ? "s" : ""}` : "" })}
        <div class="hero-txt">
          <h2>${A.avg == null ? "No scored audits yet" : `${esc(M.grade(A.avg).appraisal)}`}</h2>
          <p>Average ${esc(def.scoreLabel.toLowerCase())} of ${A.scored.length} ${esc(def.what)}${A.scored.length === 1 ? "" : "s"}, ${esc(PERIODS.find(p => p[0] === f.per)[1].toLowerCase())} ${f.year}${f.country ? " in " + esc(f.country) : ""}. Click a colour to see those projects.</p>
          ${B ? `<p class="hero-cmp">${esc(bName)}: ${B.empty ? "<b>no data in this period</b>, so there is nothing to compare" : `<b>${B.avg == null ? "no scored audits" : fmtScore(B.avg)}</b> ${delta(A.avg, B.avg, { unit: " pts", digits: 1 })}`}</p>` : ""}
          <div class="gradebar" role="group" aria-label="Projects by grade">${GRADES.map(g => byGrade[g.code] ? `<button type="button" class="${g.code}" style="flex:${byGrade[g.code]}" data-grade="${g.code}" title="${esc(g.label)}: ${byGrade[g.code]} project${byGrade[g.code] > 1 ? "s" : ""}. Click to see them.">${byGrade[g.code]}</button>` : "").join("")}</div>
          <div class="gradekey">${GRADES.map(g => `<span><i style="background:${COLORS.grade[g.code]}"></i>${esc(g.label)} ${g.min === 0 ? "below 65%" : g.min + "%+"}</span>`).join("")}</div>
        </div>
      </section>
      <section class="panel span-5"><div class="panel-h"><h2>Weakest areas</h2><span class="muted">Click a bar to see each project</span></div>
        <div class="chart" id="c-weak" style="height:${Math.max(220, weakest.length * (B ? 40 : 30) + 30)}px"></div></section>
      <section class="kpis span-12" aria-label="Key figures">
        ${kpi(A.planDone, `Planned audits done${A.planOver ? `, <b style="color:var(--g-red)">${A.planOver} overdue</b>` : ""}`, "plan", { suffix: "/" + A.plan.length, bv: B && B.planDone, goodUp: true, extra: `<div class="k-meter"><b style="width:${pct(A.planDone, A.plan.length) || 0}%"></b></div>` })}
        ${kpi(A.open.length, "Open NCRs", "ncrs:open", { bv: B && B.open.length })}
        ${kpi(A.review.length, "NCR evidence waiting for review", "ncrs:review", { alert: A.review.length > 0, bv: B && B.review.length })}
        ${kpi(A.unsent.length, "Reports not sent after 7 days", "audits:unsent", { alert: A.unsent.length > 0, bv: B && B.unsent.length })}
        ${kpi(A.overdue.length, "NCRs past the deadline", "ncrs:overdue", { alert: A.overdue.length > 0, bv: B && B.overdue.length })}
        ${kpi(A.serious.length, "Serious NCRs", "ncrs:serious", { alert: A.serious.length > 0, bv: B && B.serious.length })}
        ${kpi(onTimeA, "NCRs closed on time", "ncrs:closed", { suffix: onTimeA == null ? "" : "%", bv: onTimeB, goodUp: true })}
      </section>
      <section class="panel span-5"><div class="panel-h"><h2>Projects</h2><span class="muted">Latest score. Click to open the audit</span></div>
        <div class="league" id="league" style="max-height:470px;overflow-y:auto"></div></section>
      <section class="panel span-7"><div class="panel-h"><h2>${esc(def.sectionsLabel)}</h2><span class="muted">Latest audit of each project. Click a square to open it</span></div>
        <div class="chart tall" id="c-heat"></div></section>
      <section class="panel span-6"><div class="panel-h"><h2>Score by month</h2><span class="muted">${B ? `${esc(aName)} against ${esc(bName)}` : "Average score and number of audits"}. Click a month</span></div><div class="chart" id="c-trend"></div></section>
      <section class="panel span-6"><div class="panel-h"><h2>Audit plan ${f.year}</h2><span class="muted">${A.planDone} done of ${A.plan.length}</span><a class="act btn sm ghost" href="${link("plan")}">Open plan</a></div><div class="chart" id="c-plan"></div></section>
      <section class="panel span-6"><div class="panel-h"><h2>NCRs by type</h2><span class="muted">${A.ncrs.length} NCRs. Click a bar to list them</span><a class="act btn sm ghost" href="${link("ncrs")}">NCR register</a></div><div class="chart tall" id="c-cls"></div></section>
      <section class="panel span-3"><div class="panel-h"><h2>Root causes</h2></div><div class="chart tall" id="c-root"></div></section>
      <section class="panel span-3"><div class="panel-h"><h2>Open NCRs by project</h2></div><div class="chart tall" id="c-open"></div></section>`;
    countUp(dash);

    // league
    const rows = [...A.latest.values()].sort((p, q2) => q2.s.total - p.s.total);
    root.querySelector("#league").innerHTML = rows.length ? rows.map((x, i) => {
      const p = M.project(x.a.project_id);
      const hist = M.audits(mod).filter(a => a.project_id === p.id && M.finished(a)).slice(0, 5).reverse().map(a => M.score(a).total);
      return `<div class="league-row" data-a="${esc(x.a.id)}" role="link" tabindex="0" style="animation-delay:${still() ? 0 : i * 40}ms"><span class="rk">${i + 1}</span><span class="nm"><b>${esc(p.name)}</b><small>${esc(p.code)}, ${esc(p.city)}, ${esc(fmtDate(x.a.date))}</small></span>${spark(hist)}${mtag(x.s.total)}</div>`;
    }).join("") : `<p class="muted">No scored audits in this period.</p>`;

    const anim = still() ? { animation: false } : { animationDuration: 900, animationEasing: "cubicOut", animationDelay: i => i * 45 };
    const charts = [];
    const on = (c, fn) => { if (c) c.on("click", fn); return c; };
    // weakest areas (with the comparison beside it)
    const wB = Object.fromEntries(weakB.map(w => [w.id, w.avg]));
    charts.push(on(await chart(root.querySelector("#c-weak"), {
      ...anim,
      grid: { left: 8, right: 46, top: B ? 26 : 4, bottom: 4, containLabel: true },
      legend: B ? { top: 0, right: 0, icon: "roundRect", textStyle: { color: COLORS.muted } } : undefined,
      xAxis: { type: "value", max: 100, show: false },
      yAxis: { type: "category", inverse: true, data: weakest.map(w => w.title), ...axisStyle, axisLabel: { ...axisStyle.axisLabel, width: 210, overflow: "truncate" } },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: ps => `<b>${esc(weakest[ps[0].dataIndex].title)}</b><br>` + ps.map(p => `${p.marker}${esc(p.seriesName)}: <b>${p.value == null ? "N/A" : p.value.toFixed(0) + "%"}</b>`).join("<br>") + `<br><span style="color:#8494aa">${weakest[ps[0].dataIndex].n} project${weakest[ps[0].dataIndex].n === 1 ? "" : "s"} rated. Click for the list</span>` },
      series: [
        { name: aName, type: "bar", barWidth: B ? 12 : 14, cursor: "pointer", data: weakest.map(w => ({ value: Math.round(w.avg * 10) / 10, itemStyle: { color: gradeColor(w.avg), borderRadius: [0, 4, 4, 0] } })), label: { show: true, position: "right", formatter: p => p.value.toFixed(0) + "%", fontWeight: 700 }, emphasis: { focus: "series" } },
        ...(B ? [{ name: bName, type: "bar", barWidth: 8, cursor: "pointer", data: weakest.map(w => (wB[w.id] == null ? null : Math.round(wB[w.id] * 10) / 10)), itemStyle: { color: "#9fb0c4", borderRadius: [0, 3, 3, 0] }, label: { show: true, position: "right", formatter: p => (p.value == null ? "" : p.value.toFixed(0) + "%"), color: COLORS.muted, fontSize: 11 } }] : []),
      ],
    }), p => itemDetail(mod, def, weakest[p.dataIndex], A)));
    charts.push(on(await heat(root.querySelector("#c-heat"), def, mod, [...A.latest.values()], anim), p => { const x = p.data && p.data.a; if (x) go(link("audit", x)); }));
    // trend by month, with the comparison as a dashed line
    charts.push(on(await chart(root.querySelector("#c-trend"), {
      ...anim,
      grid: { left: 8, right: 8, top: 30, bottom: 4, containLabel: true },
      legend: { top: 0, right: 0, icon: "roundRect", textStyle: { color: COLORS.muted } },
      tooltip: { trigger: "axis", valueFormatter: v => (v == null ? "–" : v) },
      xAxis: { type: "category", data: MONTHS.map(monthName), ...axisStyle },
      yAxis: [{ type: "value", min: 40, max: 100, ...axisStyle, axisLabel: { ...axisStyle.axisLabel, formatter: "{value}%" } }, { type: "value", show: false }],
      series: [
        { name: "Audits", type: "bar", yAxisIndex: 1, data: A.mCnt, barWidth: 16, cursor: "pointer", itemStyle: { color: "#dbe4ee", borderRadius: [3, 3, 0, 0] }, emphasis: { itemStyle: { color: "#b9c8d9" } } },
        { name: B ? `${aName} score` : "Average score", type: "line", data: A.mAvg, connectNulls: true, smooth: 0.25, symbolSize: 10, cursor: "pointer", lineStyle: { color: COLORS.navy, width: 3 }, itemStyle: { color: p => gradeColor(p.value) },
          markLine: { silent: true, symbol: "none", label: { formatter: "{c}%", color: COLORS.muted, position: "insideEndTop" }, lineStyle: { type: "dashed", color: "#9fb0c4" }, data: [{ yAxis: 85 }, { yAxis: 65 }] } },
        ...(B ? [{ name: `${bName} score`, type: "line", data: B.mAvg, connectNulls: true, smooth: 0.25, symbolSize: 7, lineStyle: { color: "#9fb0c4", width: 2, type: "dashed" }, itemStyle: { color: "#9fb0c4" } }] : []),
      ],
    }), p => { if (p.seriesName && p.seriesName.startsWith(bName) && B) return; toAudits({ month: p.dataIndex + 1 }); }));
    // plan by month
    const ps = ["done", "progress", "due", "overdue", "planned"], pc = { done: COLORS.grade.green, progress: "#3d7dd8", due: COLORS.grade.orange, overdue: COLORS.grade.red, planned: "#cfd9e5" };
    charts.push(on(await chart(root.querySelector("#c-plan"), {
      ...anim,
      grid: { left: 8, right: 8, top: 30, bottom: 4, containLabel: true },
      legend: { top: 0, right: 0, icon: "roundRect", textStyle: { color: COLORS.muted } },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      xAxis: { type: "category", data: MONTHS.map(monthName), ...axisStyle },
      yAxis: { type: "value", minInterval: 1, ...axisStyle },
      series: ps.map(s => ({ name: M.PLAN_STATE[s], type: "bar", stack: "p", barWidth: 18, cursor: "pointer", emphasis: { focus: "series" }, itemStyle: { color: pc[s] }, data: MONTHS.map(m => A.plan.filter(p => p.month === m && M.planStatus(p, today) === s).length || null) })),
    }), () => go(link("plan"))));
    // NCR classes (top 12) stacked by severity
    const cls = {}; for (const n of A.ncrs) { const k = n.classification || "Not classified"; cls[k] = cls[k] || { Serious: 0, Major: 0, Minor: 0, t: 0 }; cls[k][n.severity]++; cls[k].t++; }
    const top = Object.entries(cls).sort((a, b) => b[1].t - a[1].t).slice(0, 12);
    charts.push(on(await chart(root.querySelector("#c-cls"), {
      ...anim,
      grid: { left: 8, right: 16, top: 30, bottom: 4, containLabel: true },
      legend: { top: 0, right: 0, icon: "roundRect", textStyle: { color: COLORS.muted } },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      xAxis: { type: "value", minInterval: 1, ...axisStyle },
      yAxis: { type: "category", inverse: true, data: top.map(t => t[0]), ...axisStyle, axisLabel: { ...axisStyle.axisLabel, width: 190, overflow: "truncate" } },
      series: ["Serious", "Major", "Minor"].map(s => ({ name: s, type: "bar", stack: "s", barWidth: 14, cursor: "pointer", emphasis: { focus: "series" }, itemStyle: { color: COLORS.sev[s] }, data: top.map(t => t[1][s] || null) })),
    }), p => toNcrs({ sev: p.seriesName, cls: top[p.dataIndex][0] === "Not classified" ? "" : top[p.dataIndex][0] })));
    const rc = {}; for (const n of A.ncrs) for (const r of (n.root_causes || [])) rc[r] = (rc[r] || 0) + 1;
    const rcs = Object.entries(rc).sort((a, b) => b[1] - a[1]);
    charts.push(on(await chart(root.querySelector("#c-root"), {
      ...anim,
      grid: { left: 8, right: 34, top: 4, bottom: 4, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: p => `${esc(p[0].name)}: <b>${p[0].value}</b> NCR${p[0].value === 1 ? "" : "s"}<br><span style="color:#8494aa">Click to list them</span>` },
      xAxis: { type: "value", show: false },
      yAxis: { type: "category", inverse: true, data: rcs.map(r => r[0]), ...axisStyle, axisLabel: { ...axisStyle.axisLabel, width: 110, overflow: "break" } },
      series: [{ type: "bar", barWidth: 16, cursor: "pointer", data: rcs.map(r => r[1]), itemStyle: { color: COLORS.navy, borderRadius: [0, 4, 4, 0] }, emphasis: { itemStyle: { color: COLORS.grade.orange } }, label: { show: true, position: "right", fontWeight: 700 } }],
    }), p => toNcrs({ root: rcs[p.dataIndex][0] })));
    const op = {}; for (const n of A.open) { op[n.project_id] = op[n.project_id] || { o: 0, d: 0 }; if (M.ncrState(n, today) === "overdue") op[n.project_id].d++; else op[n.project_id].o++; }
    const ops = Object.entries(op).sort((a, b) => (b[1].o + b[1].d) - (a[1].o + a[1].d)).slice(0, 10);
    charts.push(on(await chart(root.querySelector("#c-open"), {
      ...anim,
      grid: { left: 8, right: 10, top: 30, bottom: 4, containLabel: true },
      legend: { top: 0, right: 0, icon: "roundRect", textStyle: { color: COLORS.muted } },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: ps2 => `${esc(M.project(ops[ps2[0].dataIndex][0]).name)}<br>` + ps2.map(p => `${p.marker}${p.seriesName}: ${p.value || 0}`).join("<br>") + `<br><span style="color:#8494aa">Click to list them</span>` },
      xAxis: { type: "value", minInterval: 1, ...axisStyle },
      yAxis: { type: "category", inverse: true, data: ops.map(o => M.project(o[0]).code), ...axisStyle },
      series: [
        { name: "Past deadline", type: "bar", stack: "o", barWidth: 14, cursor: "pointer", itemStyle: { color: COLORS.grade.red }, data: ops.map(o => o[1].d || null) },
        { name: "Open", type: "bar", stack: "o", cursor: "pointer", itemStyle: { color: COLORS.grade.orange }, data: ops.map(o => o[1].o || null) },
      ],
    }), p => toNcrs({ project: ops[p.dataIndex][0], state: p.seriesName === "Past deadline" ? "overdue" : "open" })));
    disposeCharts = watchResize(charts);
  }

  root.addEventListener("click", e => {
    const k = e.target.closest("[data-go]");
    if (k) {
      const [where, what] = k.dataset.go.split(":");
      if (where === "plan") return go(link("plan"));
      if (where === "audits") return toAudits({ unsent: 1 });
      if (what === "serious") return toNcrs({ sev: "Serious" });
      return toNcrs({ state: what });
    }
    const g = e.target.closest("[data-grade]"); if (g) return toAudits({ grade: g.dataset.grade, status: "approved" });
    const r = e.target.closest(".league-row[data-a]"); if (r) return go(link("audit", r.dataset.a));
  });
  root.addEventListener("keydown", e => { const r = e.target.closest && e.target.closest(".league-row[data-a]"); if (r && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); go(link("audit", r.dataset.a)); } });
  await draw();
  return () => disposeCharts();
}

// Numbers count up from zero when the dashboard draws.
function countUp(el) {
  if (still()) return;
  el.querySelectorAll("[data-count]").forEach(n => {
    const to = Number(n.dataset.count); if (!isFinite(to) || to <= 0 || n.dataset.count === "") return;
    const t0 = performance.now(), dur = 700;
    const step = t => { const k = Math.min(1, (t - t0) / dur); n.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    n.textContent = "0"; requestAnimationFrame(step);
  });
}

// One item across projects: who is weak on it, each line opens that audit.
function itemDetail(mod, def, w, A) {
  const rows = [...A.latest.values()].map(x => ({ x, v: x.a.ratings && x.a.ratings[w.id] })).filter(r => typeof r.v === "number").sort((a, b) => a.v - b.v);
  dialog({
    title: w.title, wide: true,
    body: `<p class="muted" style="margin-top:0">Rating in the latest audit of each project. Average ${w.avg.toFixed(0)}%. Click a project to open its audit.</p>
      <div class="league">${rows.map(r => { const p = M.project(r.x.a.project_id); return `<a class="league-row" href="${link("audit", r.x.a.id)}?step=score"><span class="nm"><b>${esc(p.name)}</b><small>${esc(p.code)}, ${esc(fmtDate(r.x.a.date))}</small></span>${mtag(r.v)}</a>`; }).join("")}</div>`,
    actions: [{ label: "Close", value: null }],
    onMount: wrap => wrap.addEventListener("click", e => { if (e.target.closest("a.league-row")) wrap.querySelector("[data-x]").click(); }),
  });
}

function weakItems(def, scored, n = 8) {
  const latest = new Map();
  for (const x of scored.slice().sort((p, q) => p.a.date.localeCompare(q.a.date))) latest.set(x.a.project_id, x);
  const rows = [];
  for (const p of def.parts) for (const it of p.items) {
    const vals = [...latest.values()].map(x => x.a.ratings && x.a.ratings[it.id]).filter(v => typeof v === "number");
    if (vals.length) rows.push({ id: it.id, title: it.title, avg: vals.reduce((a, b) => a + b, 0) / vals.length, n: vals.length });
  }
  return rows.sort((a, b) => a.avg - b.avg).slice(0, n);
}

function spark(vals) {
  const v = vals.filter(x => x != null);
  if (v.length < 2) return `<span class="spark muted small">${v.length ? "1 audit" : ""}</span>`;
  const w = 110, h = 28, lo = 40, hi = 100;
  const pts = v.map((x, i) => [4 + (i * (w - 8)) / (v.length - 1), h - 4 - ((Math.max(lo, x) - lo) / (hi - lo)) * (h - 8)]);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="#9fb0c4" stroke-width="2"/>${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${gradeColor(v[i])}"/>`).join("")}</svg>`;
}

async function heat(el, def, mod, rows, anim) {
  rows = rows.slice().sort((a, b) => b.s.total - a.s.total);
  const projs = rows.map(x => M.project(x.a.project_id));
  let yLabels, data = [];
  if (mod === "full") {
    const items = def.parts.flatMap(p => p.items);
    yLabels = items.map(it => it.title);
    rows.forEach((x, xi) => items.forEach((it, yi) => { const v = x.a.ratings[it.id]; data.push({ value: [xi, yi, typeof v === "number" ? v : "-"], a: x.a.id }); }));
  } else {
    yLabels = def.parts.map(p => def.partTitle(p));
    rows.forEach((x, xi) => x.s.parts.forEach((p, yi) => data.push({ value: [xi, yi, p.score == null ? "-" : Math.round(p.score * 1000) / 10], a: x.a.id })));
  }
  el.style.height = Math.max(320, yLabels.length * 22 + 70) + "px";
  const narrow = el.clientWidth < 600;
  return chart(el, {
    ...anim,
    grid: { left: 8, right: 8, top: 6, bottom: 50, containLabel: true },
    tooltip: { formatter: p => `${esc(projs[p.value[0]].name)}<br>${esc(yLabels[p.value[1]])}: <b>${p.value[2] === "-" ? "N/A" : p.value[2] + "%"}</b><br><span style="color:#8494aa">Click to open the audit</span>` },
    xAxis: { type: "category", data: projs.map(p => p.code), ...axisStyle, axisLabel: { ...axisStyle.axisLabel, rotate: 60, fontSize: 11 }, splitArea: { show: false } },
    yAxis: { type: "category", data: yLabels, inverse: true, ...axisStyle, axisLabel: { ...axisStyle.axisLabel, width: narrow ? 120 : 200, overflow: "truncate", fontSize: narrow ? 10 : 12 } },
    visualMap: { show: false, type: "piecewise", dimension: 2, pieces: [{ min: 85, color: COLORS.grade.green }, { min: 75, max: 85, color: COLORS.grade.orange }, { min: 65, max: 75, color: COLORS.grade.yellow }, { max: 65, color: COLORS.grade.red }], outOfRange: { color: "#e8edf3" } },
    series: [{ type: "heatmap", data, cursor: "pointer", itemStyle: { borderColor: "#fff", borderWidth: 2, borderRadius: 3 }, emphasis: { itemStyle: { borderColor: COLORS.ink, borderWidth: 2, shadowBlur: 8, shadowColor: "rgba(0,0,0,.25)" } } }],
  });
}
