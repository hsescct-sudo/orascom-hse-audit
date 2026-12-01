// Rules that administrators build from blocks in Settings, Rules.
// A rule is a list of blocks (tokens). It is read, never run as code.
import * as S from "./store.js";
import * as M from "./model.js";
import { todayISO, daysBetween, esc } from "./ui.js";
import { GRADES } from "./templates.js";

// Fields a rule can use, by where the rule is shown.
export const FIELDS = {
  audit: [
    { id: "score", label: "Audit score %" },
    { id: "serious", label: "Serious NCRs" },
    { id: "major", label: "Major NCRs" },
    { id: "minor", label: "Minor NCRs" },
    { id: "repeated", label: "Repeated NCRs" },
    { id: "ncrs", label: "All NCRs" },
    { id: "days", label: "Days since audit" },
  ],
  ncr: [
    { id: "severity", label: "NCR type", text: true, options: ["Minor", "Major", "Serious"] },
    { id: "daysopen", label: "Days since NCR" },
    { id: "dayslate", label: "Days past deadline" },
    { id: "repeated", label: "Repeated (1 or 0)" },
  ],
};
export const WHERE = { audit: "Audit, Finish step", ncr: "NCR page" };
export const BLOCKS = [
  ["num", "123"], ["txt", "Text"], ["par", "( )"],
  ["op", "+"], ["op", "−"], ["op", "×"], ["op", "÷"],
  ["if", "IF"], ["if", "ELSE IF"], ["if", "ELSE"],
  ["op", "="], ["op", "≠"], ["op", "<"], ["op", ">"], ["op", "<="], ["op", ">="],
  ["logic", "AND"], ["logic", "OR"],
];
const KINDS = new Set(["var", "num", "txt", "op", "if", "par", "logic"]);
const OPS = new Set(BLOCKS.map(b => b[1]).concat(["(", ")"]));

export const fieldOf = (on, id) => (FIELDS[on] || []).find(f => f.id === id);

// Only well formed blocks are kept: a rule saved by anyone else can't carry anything odd.
export function cleanRule(r) {
  const on = r && r.on === "ncr" ? "ncr" : "audit";
  const toks = (Array.isArray(r && r.toks) ? r.toks : []).slice(0, 200).filter(t => t && KINDS.has(t.k)).map(t => {
    if (t.k === "var") return fieldOf(on, t.v) ? { k: "var", v: t.v } : null;
    if (t.k === "num") return { k: "num", v: String(t.v ?? "").slice(0, 12) };
    if (t.k === "txt") return { k: "txt", v: String(t.v ?? "").slice(0, 60) };
    return OPS.has(t.v) ? { k: t.k, v: t.v } : null;
  }).filter(Boolean);
  return { id: String((r && r.id) || S.uid("rul")).slice(0, 40), name: String((r && r.name) || "New rule").slice(0, 60), on, off: !!(r && r.off), toks };
}
export const rules = () => (Array.isArray(S.settings().rules) ? S.settings().rules : []).map(cleanRule);
export const saveRules = list => S.saveSettings({ rules: list.map(cleanRule) });

// ---------- reading a rule ----------
// Returns { value } or { error }. value is a number, text, or true / false.
export function evaluate(toks, vals) {
  let p = 0;
  const is = (k, v) => toks[p] && toks[p].k === k && (v === undefined || toks[p].v === v);
  const need = (k, v, msg) => { if (!is(k, v)) throw new Error(msg); return toks[p++]; };
  const num = x => { if (typeof x === "number") return x; if (typeof x === "boolean") return x ? 1 : 0; const n = Number(x); if (x === "" || !isFinite(n)) throw new Error("Text can't be used in a sum"); return n; };
  const truthy = x => !!x;
  function group() { need("par", "(", "Put ( ) after IF, ELSE IF and ELSE"); const x = expr(); need("par", ")", "A ( is not closed"); return x; }
  function skipRest() { while (is("if", "ELSE IF")) { p++; group(); group(); } if (is("if", "ELSE")) { p++; group(); } }
  function ifx() {
    p++;
    const c = group(), a = group();
    if (truthy(c)) { skipRest(); return a; }
    while (is("if", "ELSE IF")) { p++; const c2 = group(), a2 = group(); if (truthy(c2)) { skipRest(); return a2; } }
    if (is("if", "ELSE")) { p++; return group(); }
    return "";
  }
  function expr() { let x = andx(); while (is("logic", "OR")) { p++; const y = andx(); x = truthy(x) || truthy(y); } return x; }
  function andx() { let x = cmp(); while (is("logic", "AND")) { p++; const y = cmp(); x = truthy(x) && truthy(y); } return x; }
  function cmp() {
    let x = add();
    if (is("op") && ["=", "≠", "<", ">", "<=", ">="].includes(toks[p].v)) {
      const o = toks[p++].v, y = add();
      const bothNum = typeof x === "number" && typeof y === "number";
      if (o === "=") return bothNum ? x === y : String(x).toLowerCase() === String(y).toLowerCase();
      if (o === "≠") return bothNum ? x !== y : String(x).toLowerCase() !== String(y).toLowerCase();
      const a = num(x), b = num(y);
      return { "<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b }[o];
    }
    return x;
  }
  function add() { let x = mul(); while (is("op", "+") || is("op", "−")) { const o = toks[p++].v, y = mul(); x = o === "+" ? num(x) + num(y) : num(x) - num(y); } return x; }
  function mul() {
    let x = atom();
    while (is("op", "×") || is("op", "÷")) { const o = toks[p++].v, y = atom(); if (o === "÷" && num(y) === 0) throw new Error("Division by zero"); x = o === "×" ? num(x) * num(y) : num(x) / num(y); }
    return x;
  }
  function atom() {
    const t = toks[p];
    if (!t) throw new Error("The rule ends too early");
    if (t.k === "num") { p++; if (t.v === "" || !isFinite(Number(t.v))) throw new Error("A number block is empty"); return Number(t.v); }
    if (t.k === "txt") { p++; return t.v; }
    if (t.k === "var") { p++; const v = vals[t.v]; if (v == null) throw new Error("No value yet"); return v; }
    if (t.k === "if" && t.v === "IF") return ifx();
    if (t.k === "par" && t.v === "(") { p++; const x = expr(); need("par", ")", "A ( is not closed"); return x; }
    throw new Error(`"${t.v}" is in the wrong place`);
  }
  try {
    if (!toks.length) return { error: "The rule is empty" };
    const value = expr();
    if (p < toks.length) throw new Error(`"${toks[p].v}" is in the wrong place`);
    return { value };
  } catch (e) { return { error: e.message }; }
}
export function show(v) {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return String(Math.round(v * 100) / 100);
  return v === "" ? "No result" : String(v);
}
// A result that reads as a grade gets the grade colour.
export function colourOf(text) {
  const g = GRADES.find(x => x.label.toLowerCase() === String(text).toLowerCase() || x.appraisal.toLowerCase() === String(text).toLowerCase());
  return g ? g.code : "";
}

// ---------- the values of a real audit or NCR ----------
export function auditVals(a, today = todayISO()) {
  const sc = M.score(a), list = M.auditNCRs(a);
  const count = s => list.filter(n => n.severity === s).length;
  return {
    score: sc.total == null ? null : Math.round(sc.total * 10) / 10,
    serious: count("Serious"), major: count("Major"), minor: count("Minor"),
    repeated: list.filter(n => n.repeated).length, ncrs: list.length,
    days: a.date ? daysBetween(a.date, today) : null,
  };
}
export function ncrVals(n, today = todayISO()) {
  return {
    severity: n.severity || "",
    daysopen: n.date ? daysBetween(n.date, today) : null,
    dayslate: n.due_date && n.status !== "Closed" ? Math.max(0, daysBetween(n.due_date, today)) : 0,
    repeated: n.repeated ? 1 : 0,
  };
}
// The rules for a place, each with its result.
export function resultsFor(on, vals) {
  return rules().filter(r => r.on === on && !r.off && r.toks.length).map(r => {
    const res = evaluate(r.toks, vals);
    return { name: r.name, text: res.error ? "" : show(res.value), error: res.error || "" };
  });
}

// Ready-made examples an administrator can add and change.
export const EXAMPLES = () => {
  const V = id => ({ k: "var", v: id }), N = n => ({ k: "num", v: String(n) }), T = s => ({ k: "txt", v: s }), O = o => ({ k: "op", v: o });
  const IF = { k: "if", v: "IF" }, EIF = { k: "if", v: "ELSE IF" }, EL = { k: "if", v: "ELSE" }, L = { k: "par", v: "(" }, R = { k: "par", v: ")" }, OR = { k: "logic", v: "OR" };
  return [
    { name: "Escalate to the HSE Director", on: "audit", toks: [IF, L, V("serious"), O(">="), N(1), OR, V("score"), O("<"), N(65), R, L, T("Yes, send to the HSE Director"), R, EL, L, T("No"), R] },
    { name: "Follow-up visit", on: "audit", toks: [IF, L, V("score"), O("<"), N(75), R, L, T("Plan a visit within 30 days"), R, EL, L, T("Normal plan"), R] },
    { name: "Chase the project", on: "ncr", toks: [IF, L, V("dayslate"), O(">"), N(7), R, L, T("Call the project manager"), R, EIF, L, V("dayslate"), O(">"), N(0), R, L, T("Send a reminder"), R, EL, L, T("On time"), R] },
  ].map(cleanRule);
};

// Answers of the rules set in Settings, Rules. Shown only when there are rules for this page.
export function rulesPanel(list) {
  if (!list.length) return "";
  return `<section class="panel"><div class="panel-h"><h2>Rules</h2><span class="muted">From Settings, Rules</span></div>
    <div class="rl-res">${list.map(r => `<div class="rl-row"><span>${esc(r.name)}</span>${r.error ? `<span class="muted small">${r.error === "No value yet" ? "Not enough data yet" : "This rule needs fixing"}</span>` : `<b class="rl-out sm ${colourOf(r.text)}">${esc(r.text)}</b>`}</div>`).join("")}</div></section>`;
}
