import { makeForecast, MONTHS } from "./forecast.js";

// Backend: Google Apps Script Web App bound to the private sheet «دخلي» (URL injected by build_site.py).
const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbw9hkoK4YT-wTuCKwQqaUVDuXYvUGWPGejwbNRw4Eksewkjv7CGHkr7LzBCEe1eptPu/exec";
const LINKED = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(SCRIPT_URL) || /^http:\/\/localhost:\d+\/macros\/s\/AKtest\/exec$/.test(SCRIPT_URL);

const TOKEN_LS = "dakhli_token", CACHE_LS = "dakhli_cache", PRIV_LS = "dakhli_priv";
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n, d = 0) => (n === null || n === undefined || isNaN(n)) ? "—" : Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const money = (n, d = 0) => '<span class="num">' + fmt(n, d) + "</span>";
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const DOW = ["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"];
const DAY_TYPES = ["حضور", "عارضة", "اعتيادي", "جنازة", "تصريح", "مرضي", "مأمورية", "عطلة رسمية", "تدريب"];
const KIND_CHIP = { "مرتب": "مرتب", "منحة الوزير": "منحة", "الربع سنوي": "ربع", "الذروة": "ذروة", "الأرباح": "أرباح", "بدل نقدي": "نقدي", "سلفة": "أخرى", "أخرى": "أخرى" };
const KIND_COLOR = { "مرتب": "#0f766e", "منحة": "#2563eb", "ربع": "#9333ea", "ذروة": "#ea580c", "أرباح": "#ca8a04", "نقدي": "#0891b2", "أخرى": "#64748b" };
const ERRS = { bad: "كلمة السر غلط", locked: "محاولات كتير غلط — استنى شوية وجرب تاني", badcode: "كود التفعيل غلط", haspass: "التطبيق اتفعّل قبل كده — ادخل بكلمة السر", noactivate: "كود التفعيل مش متاح أو انتهت مدته", short: "كلمة السر لازم 8 حروف على الأقل", nokey: "مفتاح جيميناي لسه مش متحط — حطه من القائمة (⋯) ← «الإعدادات»", nolink: "الربط بالشيت لسه مش جاهز", busy: "الشيت مشغول ثانية، جرب تاني", auth: "انتهت الجلسة، ادخل تاني", ai: "جيميناي مردش دلوقتي، جرب كمان شوية", quota: "وصلت للحد اليومي لطلبات الذكاء الاصطناعي", unparsed: "مقدرتش أقرا القسيمة دي", nopass: "التطبيق لسه ما اتفعّلش — اختار كلمة السر من الشيت الأول" };

let S = { data: null, F: null, tab: "home", histKind: "الكل", calY: 0, calM: 0, chat: [] };
const today = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const arDate = (s) => { if (!s) return ""; const p = s.split("-"); return Number(p[2]) + " " + MONTHS[Number(p[1]) - 1] + " " + p[0]; };

function toast(msg, ms = 2600) { const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), ms); }
function opts_delete(body) { return !!(body && body.clear); }
function route(path, method, body) {
  body = body || {}; let m;
  if (path === "/api/status") return ["ping", {}];
  if (path === "/api/login") return ["login", body];
  if (path === "/api/setup") return ["activate", body];
  if (path === "/api/logout") return ["logout", {}];
  if (path === "/api/data") return ["data", {}];
  if (path === "/api/password") return ["password", body];
  if (path === "/api/restore") return ["restore", body];
  if (path === "/api/parse") return ["parse", body];
  if (path === "/api/ai/explain") return ["explain", body];
  if (path === "/api/ai/ask") return ["ask", body];
  if (path === "/api/whatif") return ["whatif", {}];
  if (path === "/api/settings") return ["settingsPut", body];
  if (path === "/api/mail/status") return ["mailStatus", {}];
  if (path === "/api/mail/check") return ["checkMail", {}];
  if (path === "/api/mail/auto") return ["mailAuto", body];
  if (path === "/api/gemini/key") return [opts_delete(body) ? "geminiKeyClear" : "geminiKeySet", body];
  if ((m = path.match(/^\/api\/events\/(\d{4}-\d{2}-\d{2})$/))) return ["eventPut", { ...body, d: m[1] }];
  if ((m = path.match(/^\/api\/diff\/(\d+)$/))) return ["diff", { id: Number(m[1]) }];
  if ((m = path.match(/^\/api\/payments\/(\d+)\/confirm$/))) return ["paymentConfirm", { id: Number(m[1]), slip: body }];
  if ((m = path.match(/^\/api\/payments\/(\d+)$/)) && method === "DELETE") return ["paymentDelete", { id: Number(m[1]) }];
  if (path === "/api/payments") return ["paymentAdd", { slip: body }];
  return [null, {}];
}
async function api(path, opts = {}) {
  const [action, payload] = route(path, opts.method || "GET", opts.body);
  if (!action || !LINKED) return { ok: false, error: LINKED ? "notfound" : "nolink" };
  const tok = localStorage.getItem(TOKEN_LS);
  let j;
  try {
    // text/plain avoids a CORS preflight, which Apps Script cannot answer
    const res = await fetch(SCRIPT_URL, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ ...payload, action, token: tok || undefined }), redirect: "follow", credentials: "omit" });
    j = await res.json();
  } catch (e) { if (opts.throwOffline) throw e; throw new Error("offline"); }
  if (j && j.error === "auth" && !opts.noLogout) { logout(ERRS.auth); throw new Error("auth"); }
  return j || { ok: false, error: "server" };
}

// ---------- auth ----------
async function boot() {
  if (localStorage.getItem(PRIV_LS) === "1") document.body.classList.add("priv");
  if (localStorage.getItem(TOKEN_LS)) { showApp(); return load(); }
  $("#lock").classList.remove("hidden");
  if (!LINKED) { $("#lockSub").textContent = "الربط بالشيت لسه مش جاهز"; return; }
  let st; try { st = await api("/api/status", { noLogout: true }); } catch { st = { ok: false }; }
  if (st.ok && st.hasPassword === false) { $("#setupForm").classList.remove("hidden"); $("#lockSub").textContent = "أول مرة: اكتب كود التفعيل واختار كلمة السر"; $("#activateForm").classList.toggle("hidden", !st.canActivate); $("#setupWait").classList.toggle("hidden", !!st.canActivate); if (!st.canActivate) $("#lockSub").textContent = "التطبيق لسه ما اتفعّلش"; }
  else $("#loginForm").classList.remove("hidden");
  if (!st.ok) $("#lockErr").textContent = "مش قادر أوصل للشيت دلوقتي — اتأكد من النت";
}
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault(); $("#lockErr").textContent = "";
  let j; try { j = await api("/api/login", { method: "POST", body: { password: $("#loginPw").value }, noLogout: true }); } catch { $("#lockErr").textContent = "مش قادر أوصل للشيت دلوقتي"; return; }
  if (!j.ok) { $("#lockErr").textContent = ERRS[j.error] || "حصلت مشكلة"; return; }
  localStorage.setItem(TOKEN_LS, j.token); $("#loginPw").value = ""; showApp(); load();
});
$("#setupRetry").addEventListener("click", () => location.reload());
$("#activateForm").addEventListener("submit", async (e) => {
  e.preventDefault(); $("#lockErr").textContent = "";
  if ($("#setupPw").value !== $("#setupPw2").value) { $("#lockErr").textContent = "كلمتين السر مش زي بعض"; return; }
  let j; try { j = await api("/api/setup", { method: "POST", body: { code: $("#setupCode").value, password: $("#setupPw").value }, noLogout: true }); } catch { $("#lockErr").textContent = "مش قادر أوصل للشيت دلوقتي"; return; }
  if (!j.ok) { $("#lockErr").textContent = ERRS[j.error] || "حصلت مشكلة"; return; }
  localStorage.setItem(TOKEN_LS, j.token); showApp(); load(); toast("تمام! التطبيق اتفعّل");
});
function showApp() { $("#lock").classList.add("hidden"); $("#app").classList.remove("hidden"); }
async function logout(msg) {
  const tok = localStorage.getItem(TOKEN_LS);
  if (tok && !msg) { try { await api("/api/logout", { method: "POST", body: {}, noLogout: true }); } catch {} }
  localStorage.removeItem(TOKEN_LS); localStorage.removeItem(CACHE_LS); S.data = null;
  $("#app").classList.add("hidden"); $("#lock").classList.remove("hidden"); $("#setupForm").classList.add("hidden"); $("#loginForm").classList.remove("hidden");
  $("#lockErr").textContent = msg || "";
}

// ---------- data ----------
async function load() {
  try {
    const j = await api("/api/data");
    if (!j.ok) throw new Error(j.error);
    S.data = j; localStorage.setItem(CACHE_LS, JSON.stringify(j)); $("#offbar").classList.add("hidden");
  } catch (e) {
    if (e.message === "auth") return;
    const c = localStorage.getItem(CACHE_LS); if (!c) { toast("مش قادر أوصل للسيرفر"); return; }
    S.data = JSON.parse(c); $("#offbar").classList.remove("hidden");
  }
  rebuild(); render();
}
function rebuild() {
  const d = S.data; if (!d || !d.settings) { S.F = null; return; }
  S.F = makeForecast({ settings: d.settings, events: d.events, history: d.payments, prodActual: d.prodActual, today: today() });
}
function forecastPays(months = 12) { const t = today(); return S.F ? S.F.simulateYear(+t.slice(0, 4), +t.slice(5, 7), months) : []; }

// ---------- tabs ----------
document.querySelectorAll("nav.bottom button").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
function setTab(t) { S.tab = t; document.querySelectorAll("nav.bottom button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t)); document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.id !== "tab-" + t)); render(); window.scrollTo(0, 0); }
function render() { if (!S.data) return; ({ home: renderHome, history: renderHistory, cal: renderCal, add: renderAdd, ask: renderAsk })[S.tab](); }

// ---------- home ----------
function kindChip(k) { const c = KIND_CHIP[k] || k; return '<span class="chip k-' + esc(c) + '">' + esc(c) + "</span>"; }
function renderHome() {
  const d = S.data, el = $("#tab-home"); let h = "";
  if (d.pending && d.pending.length) {
    h += '<div class="card pending"><h2>قسايم مستنية مراجعتك <span class="chip">' + d.pending.length + "</span></h2><div class='list'>" +
      d.pending.map((p) => '<div class="li click" data-pending="' + p.id + '"><div class="l"><span class="t">' + esc(p.parsed ? p.type : "إيميل محتاج تحليل") + '</span><span class="s">' + esc(p.parsed ? arDate(p.date) : "اتبعت " + arDate(p.date)) + " · راجع وأكّد</span>" + reportBadge(p.id) + "</div><span class='v'>" + (p.parsed ? money(p.N) : "🔍") + "</span></div>").join("") + "</div></div>";
  }
  if (!S.F) { el.innerHTML = h + '<div class="card">مفيش إعدادات توقع لسه. استرجع نسخة احتياطية من القائمة.</div>'; bindPending(el); return; }
  const pays = forecastPays(12), t = today();
  const next = pays.filter((p) => p.date >= t && !p.actual);
  const n0 = next[0];
  if (n0) h += '<div class="card hero"><div class="muted">الصرفية الجاية · ' + esc(n0.name) + "</div><div class='big'>" + money(n0.net) + ' <small style="font-size:16px">ج</small></div><div class="row"><span>حوالي ' + esc(arDate(n0.date)) + "</span><span>إجمالي " + money(n0.gross) + " · استقطاعات " + money(n0.dedTotal) + "</span></div></div>";
  h += '<div class="card"><h2>الصرفيات الجاية <span class="muted">توقع</span></h2><div class="list">' + next.slice(1, 6).map((p) => '<div class="li"><div class="l"><span class="t">' + esc(p.name) + " " + kindChip(p.kind) + '</span><span class="s">حوالي ' + esc(arDate(p.date)) + '</span></div><span class="v">' + money(p.net) + "</span></div>").join("") + "</div></div>";
  const loans = (d.settings.loans || []).filter((l) => l.balance > 0);
  h += '<div class="card"><h2>السلف والأقساط <span class="muted">بعد قسيمة ' + esc(arDate(d.settings.snapshotDate)) + "</span></h2><div class='list'>" + loans.map((l) => { const months = l.amount ? Math.ceil(l.balance / l.amount) : 0; return '<div class="li"><div class="l" style="flex:1"><span class="t">' + esc(l.name) + '</span><span class="s">القسط ' + money(l.amount, 2) + " · حوالي " + months + ' قسط باقيين</span></div><span class="v">' + money(l.balance, 2) + "</span></div>"; }).join("") + "</div></div>";
  const y = +t.slice(0, 4); const au = S.F.countAnnualInYear(y), cu = S.F.countCasualYear(y);
  const ae = d.settings.annualEntitlement || 0, ce = d.settings.casualEntitlement || 0;
  h += '<div class="card"><h2>رصيد الإجازات ' + y + '</h2><div class="grid2"><div class="stat"><div class="k">اعتيادي باقي</div><div class="v">' + money(ae - au) + ' <small class="muted">من ' + ae + '</small></div><div class="bar"><i style="width:' + Math.min(100, (au / ae) * 100 || 0) + '%"></i></div></div><div class="stat"><div class="k">عارضة باقي</div><div class="v">' + money(ce - cu) + ' <small class="muted">من ' + ce + '</small></div><div class="bar"><i style="width:' + Math.min(100, (cu / ce) * 100 || 0) + '%;background:#f43f5e"></i></div></div></div><p class="small muted" style="margin:8px 0 0">كل عارضة بتقلل مرتب الشهر اللي بعده. جرّب من «الإجازات» أو اسأل «لو أخدت عارضتين هخسر كام؟»</p></div>';
  el.innerHTML = h; bindPending(el);
}
function legend(keys) { return '<div class="legend">' + keys.map((k) => '<span class="chip"><i style="width:8px;height:8px;border-radius:2px;background:' + KIND_COLOR[k] + ';display:inline-block"></i>' + k + "</span>").join("") + "</div>"; }
function barChart(cols, h = 150) {
  const W = 340, pad = 18, bw = (W - pad) / cols.length; const max = Math.max(1, ...cols.map((c) => c.parts.reduce((s, p) => s + Math.max(0, p.v), 0)));
  let svg = '<svg class="chart num-chart" viewBox="0 0 ' + W + " " + (h + 18) + '" role="img" aria-label="رسم بياني">';
  cols.forEach((c, i) => { let y = h; const x = W - (i + 1) * bw + bw * 0.18; c.parts.forEach((p) => { const ph = (Math.max(0, p.v) / max) * (h - 8); y -= ph; svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw * 0.64).toFixed(1) + '" height="' + ph.toFixed(1) + '" rx="2" fill="' + p.c + '"/>'; }); svg += '<text x="' + (x + bw * 0.32).toFixed(1) + '" y="' + (h + 13) + '" text-anchor="middle">' + esc(c.label) + "</text>"; });
  return svg + "</svg>";
}
function bindPending(el) { el.querySelectorAll("[data-pending]").forEach((x) => x.addEventListener("click", () => openPending(+x.dataset.pending))); }

// ---------- history ----------
function renderHistory() {
  const d = S.data, el = $("#tab-history");
  const kinds = ["الكل", ...new Set(d.payments.map((p) => p.kind))];
  const list = d.payments.filter((p) => S.histKind === "الكل" || p.kind === S.histKind).slice().reverse();
  const byYm = {}; d.payments.forEach((p) => { if (S.histKind !== "الكل" && p.kind !== S.histKind) return; (byYm[p.ym] = byYm[p.ym] || []).push(p); });
  const yms = Object.keys(byYm).sort().slice(-13);
  const total = list.reduce((s, p) => s + p.N, 0);
  let h = '<div class="chips">' + kinds.map((k) => '<button data-k="' + esc(k) + '" class="' + (k === S.histKind ? "on" : "") + '">' + esc(k) + "</button>").join("") + "</div>";
  h += '<div class="card"><h2>الصافي شهر بشهر <span class="muted">' + list.length + " قسيمة · " + money(total) + " ج</span></h2>" + barChart(yms.map((ym) => ({ label: MONTHS[+ym.slice(5) - 1].slice(0, 3), parts: byYm[ym].map((p) => ({ v: p.N, c: KIND_COLOR[KIND_CHIP[p.kind]] || "#64748b" })) }))) + "</div>";
  h += '<div class="card"><div class="list">' + list.map((p) => '<div class="li click" data-id="' + p.id + '"><div class="l"><span class="t">' + esc(p.type) + " " + kindChip(p.kind) + '</span><span class="s">' + esc(arDate(p.date)) + (p.E.length ? "" : " · إجماليات بس") + '</span></div><span class="v">' + money(p.N) + "</span></div>").join("") + "</div></div>";
  el.innerHTML = h;
  el.querySelectorAll(".chips button").forEach((b) => b.addEventListener("click", () => { S.histKind = b.dataset.k; renderHistory(); }));
  el.querySelectorAll("[data-id]").forEach((x) => x.addEventListener("click", () => openSlip(+x.dataset.id)));
}
function reportOf(id) { return (S.data && S.data.reports && S.data.reports[id]) || null; }
function reportBadge(id) { const r = reportOf(id); return r ? '<span class="chip" style="margin-top:3px;align-self:flex-start;' + (r.verdict === "منطقي" ? "background:#dcfce7;color:#166534" : "background:#fef3c7;color:#92400e") + '">' + esc(r.verdict) + (r.verdict === "منطقي" ? " ✅" : " ⚠️") + "</span>" : ""; }
function reportCard(id) {
  const r = reportOf(id); if (!r) return "";
  const ok = r.verdict === "منطقي";
  return '<div class="report" style="border:1px solid ' + (ok ? "#86efac" : "#fcd34d") + ";background:" + (ok ? "#f0fdf4" : "#fffbeb") + ';border-radius:12px;padding:10px 12px;margin:8px 0 12px"><div class="small muted" style="margin-bottom:4px">📋 تقرير التحليل' + (r.by === "gemini" ? " · الصياغة بجيميناي" : "") + "</div>" + mdSafe(r.text) + "</div>";
}
function itemsTable(rows, withBal) { return '<table class="t"><tbody>' + rows.map((r) => "<tr><td>" + esc(r.name) + (withBal && r.bal != null && r.bal !== "None" ? '<div class="small muted">الرصيد ' + money(+r.bal, 2) + "</div>" : "") + '</td><td class="n">' + money(r.amt, 2) + "</td></tr>").join("") + "</tbody></table>"; }
function openSlip(id) {
  const p = S.data.payments.find((x) => x.id === id); if (!p) return;
  let h = "<h3>" + esc(p.type) + "</h3><p class='muted small' style='margin-top:-6px'>" + esc(arDate(p.date)) + " · " + esc(p.label) + "</p>";
  h += '<div class="grid2" style="margin-bottom:10px"><div class="stat"><div class="k">الصافي</div><div class="v">' + money(p.N, 2) + '</div></div><div class="stat"><div class="k">إجمالي / استقطاعات</div><div class="v" style="font-size:14px">' + money(p.G, 2) + "<br>" + money(p.D, 2) + "</div></div></div>";
  h += reportCard(p.id);
  if (p.E.length) h += "<b>المستحقات</b>" + itemsTable(p.E) + "<br><b>الاستقطاعات</b>" + itemsTable(p.Ded, true);
  else h += '<p class="small muted">القسيمة دي متسجلة بالإجماليات بس.</p>';
  h += '<div class="btn-row" style="margin-top:12px"><button class="btn primary" id="whyBtn">ليه اتغير؟</button><button class="btn danger" id="delSlip">امسح</button></div><div id="whyOut" style="margin-top:12px"></div>';
  openSheet(h);
  $("#whyBtn").addEventListener("click", () => explain(id));
  $("#delSlip").addEventListener("click", async () => { if (!confirm("تمسح القسيمة دي؟")) return; const j = await api("/api/payments/" + id, { method: "DELETE" }); if (j.ok) { closeSheet(); toast("اتمسحت"); load(); } });
}
async function explain(id) {
  const out = $("#whyOut"); out.innerHTML = '<p class="muted">بحسب الفرق...</p>';
  const dj = await api("/api/diff/" + id); if (!dj.ok) { out.textContent = "مش لاقي القسيمة"; return; }
  const d = dj.diff; if (!d.prev) { out.innerHTML = '<div class="okbox">دي أول قسيمة من النوع ده، مفيش حاجة نقارن بيها.</div>'; return; }
  const row = (r) => "<tr><td>" + esc(r.name) + ' <span class="chip">' + esc(r.status) + '</span></td><td class="n ' + (r.delta > 0 ? "up" : "down") + '">' + (r.delta > 0 ? "+" : "") + money(r.delta, 2) + "</td></tr>";
  let h = '<div class="card" style="margin:0 0 10px"><h2>مقارنة بـ ' + esc(arDate(d.prev.date)) + '</h2><table class="t"><tbody><tr><td>الصافي</td><td class="n">' + money(d.prev.N, 2) + " ← " + money(d.cur.N, 2) + ' <b class="' + (d.totals.dN >= 0 ? "up" : "down") + '">(' + (d.totals.dN > 0 ? "+" : "") + money(d.totals.dN, 2) + ")</b></td></tr></tbody></table>";
  if (d.detailed) { if (d.earn.length) h += "<b class='small'>المستحقات</b><table class='t'><tbody>" + d.earn.map(row).join("") + "</tbody></table>"; if (d.ded.length) h += "<b class='small'>الاستقطاعات (زيادة = خصم أكتر)</b><table class='t'><tbody>" + d.ded.map(row).join("") + "</tbody></table>"; if (!d.earn.length && !d.ded.length) h += "<p class='small'>كل البنود زي ما هي.</p>"; }
  else h += '<p class="small muted">القسايم دي متسجلة بالإجماليات بس: الإجمالي ' + money(d.totals.dG, 2) + " والاستقطاعات " + money(d.totals.dD, 2) + "</p>";
  h += '</div><div id="aiWhy" class="muted small">جيميناي بيكتب الشرح...</div>';
  out.innerHTML = h;
  const j = await api("/api/ai/explain", { method: "POST", body: { id } });
  $("#aiWhy").outerHTML = j.ok ? '<div class="ai-text">' + esc(j.text) + "</div>" : '<div class="warnbox">' + esc(ERRS[j.error] || j.message || "حصلت مشكلة") + "</div>";
}

// ---------- calendar ----------
function renderCal() {
  const d = S.data, el = $("#tab-cal"); const t = today();
  if (!S.calY) { S.calY = +t.slice(0, 4); S.calM = +t.slice(5, 7); }
  const y = S.calY, m = S.calM; const ev = {}; d.events.forEach((e) => (ev[e.d] = e));
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); const lead = (first + 1) % 7; const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let h = '<div class="card"><div class="cal-head"><button class="btn" id="calPrev" aria-label="الشهر اللي فات">›</button><b>' + MONTHS[m - 1] + " " + y + '</b><button class="btn" id="calNext" aria-label="الشهر الجاي">‹</button></div><div class="cal">' + DOW.map((x) => '<div class="dow">' + x + "</div>").join("");
  for (let i = 0; i < lead; i++) h += "<div></div>";
  for (let day = 1; day <= dim; day++) {
    const ds = y + "-" + String(m).padStart(2, "0") + "-" + String(day).padStart(2, "0"); const wd = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    const e = ev[ds]; const ty = e && e.t && e.t[0] ? e.t[0] : ""; const cls = ty ? "t-" + ty.split(" ")[0] : (wd === 5 || wd === 6 ? "we" : "");
    h += '<button class="day ' + cls + (ds === t ? " today" : "") + '" data-d="' + ds + '">' + day + (ty ? "<small>" + esc(ty.split(" ")[0]) + "</small>" : "") + "</button>";
  }
  h += "</div></div>";
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  if (S.F) {
    const p = S.F.predict(ny, nm); const cas = S.F.countLeave(y, m, ["عارضة", "مرضي"]);
    h += '<div class="card"><h2>أثر الشهر ده على مرتب ' + MONTHS[nm - 1] + "</h2>" + (cas ? '<div class="warnbox">عندك ' + cas + " يوم عارضة/مرضي في " + MONTHS[m - 1] + " — هيقللوا المرتب حوالي " + money(p.reduction) + " ج</div>" : '<div class="okbox">مفيش عوارض في الشهر ده، المرتب كامل</div>') +
      '<div class="grid2"><div class="stat"><div class="k">المرتب المتوقع</div><div class="v">' + money(p.net) + '</div></div><div class="stat"><div class="k">من غير عوارض</div><div class="v">' + money(p.fullNet) + "</div></div></div></div>";
    const yy = y; h += '<div class="card"><h2>رصيد ' + yy + '</h2><div class="grid2"><div class="stat"><div class="k">اعتيادي مستخدم</div><div class="v">' + money(S.F.countAnnualInYear(yy)) + " / " + (d.settings.annualEntitlement || 0) + '</div></div><div class="stat"><div class="k">عارضة مستخدمة</div><div class="v">' + money(S.F.countCasualYear(yy)) + " / " + (d.settings.casualEntitlement || 0) + "</div></div></div></div>";
  }
  h += '<button class="btn block" id="calExport">🗓️ صدّر موقف ' + MONTHS[m - 1] + "</button>";
  el.innerHTML = h;
  $("#calExport").addEventListener("click", () => monthExportSheet(y, m));
  $("#calPrev").addEventListener("click", () => { S.calM--; if (S.calM < 1) { S.calM = 12; S.calY--; } renderCal(); });
  $("#calNext").addEventListener("click", () => { S.calM++; if (S.calM > 12) { S.calM = 1; S.calY++; } renderCal(); });
  el.querySelectorAll("[data-d]").forEach((b) => b.addEventListener("click", () => openDay(b.dataset.d)));
}
function openDay(ds) {
  const e = S.data.events.find((x) => x.d === ds) || { t: [], n: "" }; let sel = e.t[0] || "";
  openSheet("<h3>" + esc(arDate(ds)) + '</h3><div class="types">' + DAY_TYPES.map((t) => '<button data-t="' + t + '" class="' + (t === sel ? "on" : "") + '">' + t + "</button>").join("") + '</div><label>ملاحظة<input id="dayNote" value="' + esc(e.n || "") + '"></label><div class="btn-row"><button class="btn primary" id="daySave">احفظ</button><button class="btn danger" id="dayClear">امسح اليوم</button></div>');
  document.querySelectorAll(".types button").forEach((b) => b.addEventListener("click", () => { sel = b.dataset.t; document.querySelectorAll(".types button").forEach((x) => x.classList.toggle("on", x === b)); }));
  const save = async (t) => {
    const body = { t: t ? [t] : [], n: $("#dayNote").value, h: e.h || null };
    const j = await api("/api/events/" + ds, { method: "PUT", body }); if (!j.ok) { toast("ما اتحفظش"); return; }
    S.data.events = S.data.events.filter((x) => x.d !== ds); if (t) S.data.events.push({ d: ds, t: [t], n: body.n, h: body.h });
    localStorage.setItem(CACHE_LS, JSON.stringify(S.data)); rebuild(); closeSheet(); renderCal(); toast("اتحفظ — التوقع اتحدث");
  };
  $("#daySave").addEventListener("click", () => save(sel === "حضور" ? "" : sel));
  $("#dayClear").addEventListener("click", () => save(""));
}

// ---------- add slip ----------
let addMode = "text";
function renderAdd() {
  const el = $("#tab-add");
  el.innerHTML = '<div class="card"><h2>أضف قسيمة</h2><div class="seg"><button data-m="text" class="' + (addMode === "text" ? "on" : "") + '">الصق الإيميل</button><button data-m="file" class="' + (addMode === "file" ? "on" : "") + '">ارفع ملف</button><button data-m="manual" class="' + (addMode === "manual" ? "on" : "") + '">يدوي</button></div>' +
    (addMode === "text" ? '<label>انسخ نص إيميل القسيمة كله والصقه هنا<textarea id="slipText" placeholder="منحه السيد الوزير - ...&#10;الصرفية: ...&#10;اسم البند   القيمة ..."></textarea></label><button class="btn primary block" id="parseBtn">حلّل القسيمة</button>' :
     addMode === "file" ? '<label>إيميل محفوظ (.msg / .eml) أو صورة أو PDF للقسيمة<input id="slipFile" type="file" accept=".msg,.eml,message/rfc822,application/vnd.ms-outlook,image/*,application/pdf,.html,.htm,.txt"></label><button class="btn primary block" id="parseBtn">حلّل القسيمة</button><p class="small muted">الإيميلات بتتقرا على طول من غير ذكاء اصطناعي. الصور والـ PDF بيقراها جيميناي.</p>' :
     '<button class="btn primary block" id="manualBtn">افتح نموذج فاضي</button>') + '<div id="parseOut" style="margin-top:10px"></div></div>';
  el.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => { addMode = b.dataset.m; renderAdd(); }));
  if ($("#manualBtn")) $("#manualBtn").addEventListener("click", () => reviewForm({ date: today(), type: "", label: "", G: 0, D: 0, N: 0, E: [], Ded: [] }, null, "يدوي"));
  if ($("#parseBtn")) $("#parseBtn").addEventListener("click", doParse);
}
function fileToB64(f) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(f); }); }
async function doParse() {
  const out = $("#parseOut"); let body;
  if (addMode === "text") { const t = $("#slipText").value.trim(); if (!t) { toast("الصق النص الأول"); return; } body = /<table|<td/i.test(t) ? { html: t } : { text: t }; }
  else { const f = $("#slipFile").files[0]; if (!f) { toast("اختار ملف"); return; } if (f.size > 8e6) { toast("الملف كبير أوي"); return; } body = { file: { name: f.name, mime: f.type || (/\.msg$/i.test(f.name) ? "application/vnd.ms-outlook" : /\.eml$/i.test(f.name) ? "message/rfc822" : ""), data: await fileToB64(f) } }; }
  out.innerHTML = '<p class="muted">بقرا القسيمة...</p>';
  const j = await api("/api/parse", { method: "POST", body });
  if (!j.ok) { out.innerHTML = '<div class="warnbox">' + esc(ERRS[j.error] || j.message || "مقدرتش أقرا القسيمة") + '</div><button class="btn block" id="manualBtn2">ادخلها يدوي</button>'; $("#manualBtn2").addEventListener("click", () => reviewForm({ date: today(), type: "", label: "", G: 0, D: 0, N: 0, E: [], Ded: [] }, null, "يدوي")); return; }
  out.innerHTML = ""; reviewForm(j.slip, null, j.method === "deterministic" ? "اتقرت من الإيميل مباشرة" : "قراها جيميناي — راجع الأرقام كويس");
}
function reviewForm(slip, pendingId, note) {
  const s = JSON.parse(JSON.stringify(slip)); s.E = s.E || []; s.Ded = s.Ded || [];
  const itemRow = (it, ded) => '<div class="it"><input data-f="name" value="' + esc(it.name) + '" placeholder="البند"><input data-f="amt" type="number" step="0.01" value="' + (it.amt ?? "") + '" placeholder="القيمة">' + (ded ? '<input data-f="bal" type="number" step="0.01" value="' + (it.bal ?? "") + '" placeholder="الرصيد">' : "") + '<button class="x" type="button">✕</button></div>';
  openSheet("<h3>" + (pendingId ? "راجع القسيمة وأكّد" : "راجع القسيمة") + '</h3><p class="small muted" style="margin-top:-6px">' + esc(note || "") + '</p><div class="grid2"><label>التاريخ<input id="fDate" type="date" value="' + esc(s.date || today()) + '"></label><label>النوع<input id="fType" value="' + esc(s.type || "") + '" list="typesList"></label></div><datalist id="typesList">' + [...new Set(S.data.payments.map((p) => p.type))].map((t) => "<option>" + esc(t) + "</option>").join("") + '</datalist><label>الوصف<input id="fLabel" value="' + esc(s.label || "") + '"></label>' +
    '<div class="grid2" style="grid-template-columns:1fr 1fr 1fr"><label>الإجمالي<input id="fG" type="number" step="0.01" value="' + (s.G ?? "") + '"></label><label>الاستقطاعات<input id="fD" type="number" step="0.01" value="' + (s.D ?? "") + '"></label><label>الصافي<input id="fN" type="number" step="0.01" value="' + (s.N ?? "") + '"></label></div>' +
    '<b>المستحقات</b><div class="items earn" id="fE">' + s.E.map((x) => itemRow(x, false)).join("") + '</div><button class="btn" type="button" id="addE">+ بند</button><br><br><b>الاستقطاعات</b><div class="items ded" id="fDed">' + s.Ded.map((x) => itemRow(x, true)).join("") + '</div><button class="btn" type="button" id="addD">+ بند</button><div id="fCheck" class="check" style="margin-top:10px"></div>' +
    '<div class="btn-row" style="margin-top:10px"><button class="btn primary" id="fSave">' + (pendingId ? "أكّد واحفظ" : "احفظ") + "</button>" + (pendingId ? '<button class="btn danger" id="fReject">ارفض</button>' : "") + "</div>");
  const collect = () => {
    const rows = (sel, ded) => [...document.querySelectorAll(sel + " .it")].map((r) => ({ name: r.querySelector('[data-f=name]').value.trim(), amt: Number(r.querySelector('[data-f=amt]').value || 0), ...(ded ? { bal: r.querySelector('[data-f=bal]').value === "" ? null : Number(r.querySelector('[data-f=bal]').value) } : {}) })).filter((x) => x.name);
    return { date: $("#fDate").value, type: $("#fType").value.trim(), label: $("#fLabel").value.trim() || $("#fType").value.trim(), G: Number($("#fG").value || 0), D: Number($("#fD").value || 0), N: Number($("#fN").value || 0), E: rows("#fE", false), Ded: rows("#fDed", true) };
  };
  const check = () => { const c = collect(); const sE = r2(c.E.reduce((s, x) => s + x.amt, 0)), sD = r2(c.Ded.reduce((s, x) => s + x.amt, 0)); const okE = !c.E.length || Math.abs(sE - c.G) < 0.02, okD = !c.Ded.length || Math.abs(sD - c.D) < 0.02, okN = Math.abs(r2(c.G - c.D) - c.N) < 0.02;
    $("#fCheck").innerHTML = (okE && okD && okN) ? '<span class="up">✓ الأرقام متطابقة</span>' : '<span class="down">⚠ ' + [!okE ? "مجموع المستحقات " + fmt(sE, 2) + " ≠ الإجمالي" : "", !okD ? "مجموع الاستقطاعات " + fmt(sD, 2) + " ≠ الاستقطاعات" : "", !okN ? "الإجمالي − الاستقطاعات ≠ الصافي" : ""].filter(Boolean).join(" · ") + "</span>"; };
  const bindRows = () => { document.querySelectorAll(".items .x").forEach((b) => (b.onclick = () => { b.parentElement.remove(); check(); })); document.querySelectorAll(".sheet-card input").forEach((i) => (i.oninput = check)); };
  $("#addE").onclick = () => { $("#fE").insertAdjacentHTML("beforeend", itemRow({ name: "", amt: "" }, false)); bindRows(); };
  $("#addD").onclick = () => { $("#fDed").insertAdjacentHTML("beforeend", itemRow({ name: "", amt: "", bal: "" }, true)); bindRows(); };
  bindRows(); check();
  $("#fSave").onclick = async () => {
    const c = collect(); if (!c.date || !c.type) { toast("التاريخ والنوع مطلوبين"); return; }
    const j = await api(pendingId ? "/api/payments/" + pendingId + "/confirm" : "/api/payments", { method: "POST", body: c });
    if (!j.ok) { toast("ما اتحفظش"); return; }
    closeSheet(); toast(j.loansUpdated ? "اتحفظت — وأرصدة السلف اتحدثت" : "اتحفظت"); await load(); const sid = j.id || pendingId; if (sid && S.data && S.data.payments.some((p) => p.id === sid)) openSlip(sid);
  };
  if ($("#fReject")) $("#fReject").onclick = async () => { if (!confirm("ترفض القسيمة دي وتمسحها؟")) return; await api("/api/payments/" + pendingId, { method: "DELETE" }); closeSheet(); toast("اترفضت"); load(); };
}
async function openPending(id) {
  const p = S.data.pending.find((x) => x.id === id); if (!p) return;
  if (p.parsed) { reviewForm(p, id, "وصلت من الإيميل (" + (p.source || "") + ")"); const sb = $("#sheetBody"); if (sb && reportCard(id)) sb.insertAdjacentHTML("afterbegin", reportCard(id)); return; }
  openSheet('<h3>إيميل محتاج تحليل</h3><p class="small muted">ما قدرتش أقراه أوتوماتيك. ممكن جيميناي يحاول، أو تدخله يدوي.</p><textarea id="rawText" readonly>' + esc(p.raw || "") + '</textarea><div class="btn-row"><button class="btn primary" id="tryAI">حلّل بجيميناي</button><button class="btn" id="manualP">يدوي</button><button class="btn danger" id="rejP">امسح</button></div><div id="pOut"></div>');
  $("#tryAI").onclick = async () => { $("#pOut").innerHTML = '<p class="muted">بقرا...</p>'; const j = await api("/api/parse", { method: "POST", body: { text: p.raw } }); if (!j.ok) { $("#pOut").innerHTML = '<div class="warnbox">' + esc(ERRS[j.error] || j.message || "مقدرتش") + "</div>"; return; } reviewForm(j.slip, id, j.method === "deterministic" ? "اتقرت مباشرة" : "قراها جيميناي — راجع الأرقام"); };
  $("#manualP").onclick = () => reviewForm({ date: p.date, type: "", label: "", G: 0, D: 0, N: 0, E: [], Ded: [] }, id, "يدوي");
  $("#rejP").onclick = async () => { await api("/api/payments/" + id, { method: "DELETE" }); closeSheet(); load(); };
}

// ---------- ask ----------
// Safe mini-markdown for AI answers: everything is HTML-escaped first, then only bold, bullet/numbered lists and line breaks are added.
function mdInline(s) {
  return s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/__(.+?)__/g, "<b>$1</b>").replace(/(^|[^*\w])\*([^*\n]+?)\*(?!\w)/g, "$1<b>$2</b>").replace(/`([^`\n]+)`/g, "$1");
}
function mdSafe(text) {
  const lines = esc(String(text || "").replace(/\r/g, "")).split("\n");
  let out = "", list = null;
  const close = () => { if (list) { out += "</" + list + ">"; list = null; } };
  for (let raw of lines) {
    const line = raw.replace(/^\s+|\s+$/g, "");
    let m;
    if ((m = line.match(/^[-*•]\s+(.*)$/))) { if (list !== "ul") { close(); out += '<ul class="md-list">'; list = "ul"; } out += "<li>" + mdInline(m[1]) + "</li>"; continue; }
    if ((m = line.match(/^(\d+|[٠-٩]+)[.)]\s+(.*)$/))) { if (list !== "ol") { close(); out += '<ol class="md-list">'; list = "ol"; } out += "<li>" + mdInline(m[2]) + "</li>"; continue; }
    close();
    if (!line) { out += '<div class="md-gap"></div>'; continue; }
    if ((m = line.match(/^#{1,6}\s+(.*)$/))) { out += "<div><b>" + mdInline(m[1]) + "</b></div>"; continue; }
    out += "<div>" + mdInline(line) + "</div>";
  }
  close();
  return '<div class="md">' + out + "</div>";
}
function renderAsk() {
  const el = $("#tab-ask");
  el.innerHTML = '<div class="card"><h2>اسأل عن دخلك</h2>' + (S.data.ai ? "" : '<div class="warnbox">' + ERRS.nokey + "</div>") + '<div class="chat" id="chat">' + (S.chat.length ? S.chat.map((m) => '<div class="msg ' + (m.role === "user" ? "u" : "b") + '">' + (m.role === "user" || m.text === "..." ? esc(m.text) : mdSafe(m.text) + (m.warn ? '<div class="small muted" style="margin-top:6px">⚠️ فيه رقم في الرد مش موجود في بياناتك — راجعه من السجل أو «ليه اتغير؟».</div>' : "")) + "</div>").join("") : '<p class="small muted">الإجابات من أرقامك وحاسبات التطبيق — جيميناي بيصيغها بس.</p>') + '</div><form class="ask-bar" id="askForm"><input id="askIn" placeholder="اكتب سؤالك..." autocomplete="off"><button class="btn primary">اسأل</button></form></div>';
  $("#askForm").addEventListener("submit", (e) => { e.preventDefault(); const q = $("#askIn").value.trim(); if (q) ask(q); });
}
async function ask(q) {
  S.chat.push({ role: "user", text: q }); S.chat.push({ role: "model", text: "..." }); renderAsk();
  const j = await api("/api/ai/ask", { method: "POST", body: { question: q, history: S.chat.slice(0, -2).slice(-6) } });
  S.chat[S.chat.length - 1] = { role: "model", text: j.ok ? j.text : (ERRS[j.error] || j.message || "حصلت مشكلة"), warn: !!(j.ok && j.unverifiedNumbers && j.unverifiedNumbers.length) }; renderAsk();
}

// ---------- sheet / menu ----------
function openSheet(h) { $("#sheetBody").innerHTML = h; $("#sheet").classList.remove("hidden"); }
function closeSheet() { $("#sheet").classList.add("hidden"); $("#sheetBody").innerHTML = ""; }
$("#sheet").addEventListener("click", (e) => { if (e.target.hasAttribute("data-close")) closeSheet(); });
$("#privBtn").addEventListener("click", () => { const on = document.body.classList.toggle("priv"); localStorage.setItem(PRIV_LS, on ? "1" : "0"); toast(on ? "الأرقام مستخبية" : "الأرقام ظاهرة"); });
$("#menuBtn").addEventListener("click", () => {
  openSheet('<h3>القائمة</h3><div class="list menu"><div class="li" id="mXlsx">📊 تصدير Excel (السجل + التوقع)</div><div class="li" id="mMonth">🗓️ صدّر موقف الشهر</div><div class="li" id="mBackup">💾 نسخة احتياطية JSON</div><div class="li" id="mRestore">♻️ استرجاع نسخة احتياطية</div><div class="li" id="mSet">⚙️ الإعدادات (الإيميلات وجيميناي)</div><div class="li" id="mPw">🔑 تغيير كلمة السر</div><div class="li" id="mOut">🔒 خروج</div></div>');
  $("#mXlsx").onclick = exportXlsx; $("#mMonth").onclick = () => monthExportSheet(); $("#mBackup").onclick = backup; $("#mRestore").onclick = () => $("#restoreFile").click(); $("#mOut").onclick = () => { closeSheet(); logout(); }; $("#mPw").onclick = changePw; $("#mSet").onclick = settingsScreen;
});
const FREQS = [["daily", "مرة كل يوم (٩ الصبح)"], ["6h", "كل ٦ ساعات"], ["weekly", "مرة كل أسبوع (السبت ٩ الصبح)"]];
const dtLocal = (iso) => { if (!iso) return ""; const d = new Date(new Date(iso).getTime() + 2 * 3600e3); const s = d.toISOString(); return arDate(s.slice(0, 10)) + " " + s.slice(11, 16); };
async function settingsScreen() {
  openSheet('<h3>الإعدادات</h3><p class="muted">ثانية...</p>');
  let st; try { st = await api("/api/mail/status"); } catch { st = { ok: false }; }
  if (!st.ok) { $("#sheetBody").innerHTML = '<h3>الإعدادات</h3><div class="warnbox">' + esc(st.error === "notfound" ? "الإعدادات دي محتاجة تحديث السكريبت الأول." : "مش قادر أوصل للشيت دلوقتي") + "</div>"; return; }
  renderSettings(st);
}
function renderSettings(st, msg) {
  const m = st.mail || {}; const last = m.last;
  const lastTxt = last && last.at ? "آخر قراءة: " + esc(dtLocal(last.at)) + " — " + (last.messages ? last.added + " جديدة، " + last.duplicates + " مكررة، " + last.unparsed + " مش متقرين" + (last.partial ? " (لسه فيه كمان)" : "") : "مفيش إيميلات جديدة") : "لسه ما اتقرتش قبل كده";
  openSheet('<h3>الإعدادات</h3>' +
    '<div class="card"><h2>📧 إيميلات المرتب</h2>' +
    '<button class="btn primary block" id="sMailNow">اقرا الإيميلات دلوقتي</button><div id="sMailOut" class="small" style="margin-top:8px">' + (msg ? esc(msg) : "") + '</div><p class="small muted">' + lastTxt + "</p>" +
    '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px"><span>القراءة التلقائية</span><input type="checkbox" id="sAuto"' + (m.auto ? " checked" : "") + ' style="width:22px;height:22px"></label>' +
    '<label>تتكرر كل قد إيه<select id="sFreq">' + FREQS.map(([v, l]) => '<option value="' + v + '"' + (v === (m.freq || "daily") ? " selected" : "") + ">" + l + "</option>").join("") + "</select></label>" +
    '<p class="small muted" id="sAutoState">' + (m.auto ? "شغالة — " + esc((FREQS.find((f) => f[0] === m.freq) || FREQS[0])[1]) : "مقفولة — دوس «اقرا الإيميلات دلوقتي» وقت ما تحب") + "</p>" +
    (m.triggerError ? '<div class="warnbox small">مش قادر أقرا حالة القراءة التلقائية (صلاحية المؤقتات).</div>' : "") + "</div>" +
    '<div class="card"><h2>✨ مفتاح جيميناي</h2><p class="small">الحالة: <b id="sKeyState">' + (st.ai ? "متحط ✔" : "مش متحط") + "</b></p>" +
    '<label>' + (st.ai ? "غيّر المفتاح" : "حط المفتاح") + '<input id="sKey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="الصق المفتاح هنا"></label>' +
    '<div class="btn-row"><button class="btn primary" id="sKeySave">احفظ وجرّب</button>' + (st.ai ? '<button class="btn danger" id="sKeyDel">امسح المفتاح</button>' : "") + '</div><div id="sKeyOut" class="small" style="margin-top:8px"></div>' +
    '<p class="small muted">المفتاح بيتحفظ في السكريبت بتاعك بس، ومش بيظهر لأي حد بعد الحفظ.</p></div>');
  $("#sMailNow").onclick = async () => {
    const b = $("#sMailNow"), out = $("#sMailOut"); b.disabled = true; out.textContent = "بقرا الإيميلات...";
    const tot = { messages: 0, added: 0, duplicates: 0, unparsed: 0 };
    let j = { ok: false }, rounds = 0, busyTries = 0;
    for (;;) {
      try { j = await api("/api/mail/check", { method: "POST", body: {} }); } catch { j = { ok: false }; }
      if (!j.ok && j.error === "busy" && busyTries < 3) { busyTries++; out.textContent = "الشيت مشغول ثانية... بحاول تاني"; await new Promise((r) => setTimeout(r, 4000)); continue; }
      if (!j.ok) break;
      rounds++; busyTries = 0; for (const k of Object.keys(tot)) tot[k] += j[k] || 0;
      if (!j.more || rounds >= 30) break;
      out.textContent = "بقرا الإيميلات... اتقرا " + tot.messages + " لحد دلوقتي" + (j.remaining ? "، فاضل حوالي " + j.remaining : "");
    }
    const sumTxt = tot.messages ? "اتقرا " + tot.messages + " إيميل: " + tot.added + " قسيمة جديدة مستنية مراجعتك، " + tot.duplicates + " مكررة، " + tot.unparsed + " مش متقرين (محتاجة مراجعة يدوي)." : "مفيش إيميلات مرتب جديدة.";
    let s2; try { s2 = await api("/api/mail/status"); } catch { s2 = st; }
    if (!j.ok) {
      b.disabled = false; const why = j.error === "busy" ? "الشيت مشغول ثانية، دوس تاني." : "ما قدرتش أكمل قراءة الإيميلات، دوس تاني.";
      if (tot.messages) { renderSettings(s2.ok ? s2 : st, sumTxt + " " + why); if (tot.added || tot.unparsed) load(); } else out.textContent = why;
      return;
    }
    const tail = j.quota ? " وصلت للحد اليومي لجيميناي، كمّل بكرة." : j.more ? " لسه فيه إيميلات، دوس تاني تكمل." : "";
    renderSettings(s2.ok ? s2 : st, sumTxt + tail); if (tot.added || tot.unparsed) load();
  };
  const saveAuto = async () => {
    const enabled = $("#sAuto").checked, freq = $("#sFreq").value; $("#sAutoState").textContent = "بحفظ...";
    let j; try { j = await api("/api/mail/auto", { method: "POST", body: { enabled, freq } }); } catch { j = { ok: false }; }
    if (!j.ok) { $("#sAuto").checked = !!(j.mail && j.mail.auto); $("#sAutoState").textContent = j.error === "triggers" ? "ما اتحفظتش: السكريبت محتاج صلاحية المؤقتات — كلّم اللي بيظبط التطبيق." : "ما اتحفظتش، جرب تاني"; return; }
    renderSettings({ ok: true, mail: j.mail, ai: st.ai }); toast(enabled ? "القراءة التلقائية اشتغلت" : "القراءة التلقائية اتقفلت");
  };
  $("#sAuto").onchange = saveAuto;
  $("#sFreq").onchange = () => { if ($("#sAuto").checked) saveAuto(); else api("/api/mail/auto", { method: "POST", body: { enabled: false, freq: $("#sFreq").value } }).catch(() => {}); };
  $("#sKeySave").onclick = async () => {
    const key = $("#sKey").value.trim(); if (!key) { toast("الصق المفتاح الأول"); return; }
    $("#sKeyOut").textContent = "بجرّب المفتاح...";
    let j; try { j = await api("/api/gemini/key", { method: "POST", body: { key } }); } catch { j = { ok: false }; }
    $("#sKey").value = "";
    if (!j.ok) { $("#sKeyOut").textContent = j.error === "bad_key" ? "جوجل رفض المفتاح ده. اتأكد إنك نسخته كامل." : j.error === "badformat" ? "ده مش شكل مفتاح صحيح." : "ما اتحفظش، جرب تاني"; return; }
    renderSettings({ ok: true, mail: m, ai: true }); $("#sKeyOut").textContent = j.check === "ok" ? "اتحفظ والمفتاح شغال ✔" : "اتحفظ. ما قدرناش نجربه دلوقتي."; load();
  };
  if ($("#sKeyDel")) $("#sKeyDel").onclick = async () => { if (!confirm("تمسح مفتاح جيميناي؟")) return; const j = await api("/api/gemini/key", { method: "POST", body: { clear: true } }); if (j.ok) { renderSettings({ ok: true, mail: m, ai: false }); load(); } };
}
function changePw() {
  openSheet('<h3>تغيير كلمة السر</h3><label>الحالية<input id="pOld" type="password"></label><label>الجديدة (8+)<input id="pNew" type="password" minlength="8"></label><button class="btn primary block" id="pSave">غيّر</button>');
  $("#pSave").onclick = async () => { const j = await api("/api/password", { method: "POST", body: { old: $("#pOld").value, password: $("#pNew").value }, noLogout: true }); if (!j.ok) { toast(ERRS[j.error] || "ما اتغيرتش"); return; } localStorage.setItem(TOKEN_LS, j.token); closeSheet(); toast("اتغيرت — الأجهزة التانية هتحتاج تدخل تاني"); };
}
function download(name, blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function backup() { const d = S.data; download("dakhli-backup-" + today() + ".json", new Blob([JSON.stringify({ app: "dakhli", version: 1, exported: new Date().toISOString(), payments: d.payments, events: d.events, settings: d.settings, prodActual: d.prodActual }, null, 1)], { type: "application/json" })); toast("النسخة اتنزلت"); }
$("#restoreFile").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  let j; try { j = JSON.parse(await f.text()); } catch { toast("الملف مش سليم"); return; }
  if (!j.payments || !j.events || !j.settings) { toast("الملف مش نسخة من دخلي"); return; }
  if (!confirm("الاسترجاع هيستبدل كل البيانات الحالية بـ " + j.payments.length + " قسيمة. تكمل؟")) return;
  const r = await api("/api/restore", { method: "POST", body: j }); if (r.ok) { closeSheet(); toast("اترجعت " + r.payments + " قسيمة"); load(); } else toast("ما اترجعتش");
});
function loadScript(src) { return new Promise((res, rej) => { if (window.XLSX) return res(); const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
async function exportXlsx() {
  toast("بجهز الملف...");
  try { await loadScript("https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js"); } catch { toast("مقدرتش أحمل مكتبة Excel — اتأكد من النت"); return; }
  const X = window.XLSX, d = S.data, wb = X.utils.book_new();
  const ws1 = X.utils.json_to_sheet(d.payments.map((p) => ({ "التاريخ": p.date, "النوع": p.type, "الوصف": p.label, "الإجمالي": p.G, "الاستقطاعات": p.D, "الصافي": p.N })));
  const ws2 = X.utils.json_to_sheet(d.payments.flatMap((p) => [...p.E.map((x) => ({ "التاريخ": p.date, "النوع": p.type, "الجانب": "مستحق", "البند": x.name, "القيمة": x.amt, "الرصيد": "" })), ...p.Ded.map((x) => ({ "التاريخ": p.date, "النوع": p.type, "الجانب": "استقطاع", "البند": x.name, "القيمة": x.amt, "الرصيد": x.bal == null || x.bal === "None" ? "" : Number(x.bal) }))]));
  const pays = forecastPays(12);
  const ws3 = X.utils.json_to_sheet(pays.map((p) => ({ "التاريخ": p.date, "الصرفية": p.name, "الإجمالي": p.gross, "الاستقطاعات": p.dedTotal, "الصافي المتوقع": p.net, "فعلي؟": p.actual ? "فعلي" : "توقع", "الثقة": p.conf })));
  const ws4 = X.utils.json_to_sheet((d.settings.loans || []).map((l) => ({ "السلفة": l.name, "القسط": l.amount, "الرصيد": l.balance, "بتاريخ": d.settings.snapshotDate })));
  [ws1, ws2, ws3, ws4].forEach((w) => (w["!views"] = [{ RTL: true }]));
  X.utils.book_append_sheet(wb, ws1, "القسايم"); X.utils.book_append_sheet(wb, ws2, "البنود"); X.utils.book_append_sheet(wb, ws3, "التوقع 12 شهر"); X.utils.book_append_sheet(wb, ws4, "السلف");
  wb.Workbook = { Views: [{ RTL: true }] };
  X.writeFile(wb, "dakhli-" + today() + ".xlsx"); closeSheet();
}

// ---------- monthly attendance export ----------
const DOW_FULL = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
function permitLabel(h) { if (h === null || h === undefined || h === "") return "تصريح"; const x = String(h).trim(); return /[^\d.\s]/.test(x) ? "خاص/" + x : "خاص/" + x + "س"; }
function monthExportSheet(y, m) {
  const t = today(); if (!y) { y = +t.slice(0, 4); m = +t.slice(5, 7); }
  openSheet('<h3>صدّر موقف الشهر</h3><div class="cal-head"><button class="btn" id="mxPrev" aria-label="الشهر اللي فات">›</button><b>' + MONTHS[m - 1] + " " + y + '</b><button class="btn" id="mxNext" aria-label="الشهر الجاي">‹</button></div><p class="small muted">هينزل ملف Excel فيه كل أيام الشهر وحالة كل يوم، وصفحة ملخص.</p><button class="btn primary block" id="mxGo">نزّل ملف الشهر ده</button>');
  $("#mxPrev").onclick = () => monthExportSheet(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1);
  $("#mxNext").onclick = () => monthExportSheet(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1);
  $("#mxGo").onclick = () => exportMonth(y, m);
}
async function exportMonth(y, m) {
  toast("بجهز الملف...");
  try { await loadScript("https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js"); } catch { toast("مقدرتش أحمل مكتبة Excel — اتأكد من النت"); return; }
  const X = window.XLSX, d = S.data, t = today(), ev = {}; d.events.forEach((e) => (ev[e.d] = e));
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate(), rows = [], counts = {}; let permitH = 0, permitDays = 0;
  const bump = (k) => { counts[k] = (counts[k] || 0) + 1; };
  for (let day = 1; day <= dim; day++) {
    const ds = y + "-" + String(m).padStart(2, "0") + "-" + String(day).padStart(2, "0"); const wd = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    const e = ev[ds]; const ty = e && e.t && e.t[0] ? e.t[0] : ""; let st, key;
    if (ty) { key = ty; st = ty === "تصريح" ? permitLabel(e.h) : ty; if (ty === "تصريح") { permitDays++; const hv = parseFloat(String(e.h).replace(/[^\d.]/g, "")); if (!isNaN(hv)) permitH += hv; } }
    else if (wd === 5 || wd === 6) { key = st = "إجازة أسبوعية"; }
    else if (ds > t) { key = st = "لسه"; }
    else { key = st = "حضور"; }
    bump(key); rows.push({ "التاريخ": ds, "اليوم": DOW_FULL[wd], "الحالة": st, "ملاحظات": (e && e.n) || "" });
  }
  const ws1 = X.utils.json_to_sheet(rows); ws1["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 40 }];
  const sum = Object.keys(counts).map((k) => ({ "الحالة": k, "عدد الأيام": counts[k] }));
  if (permitDays) sum.push({ "الحالة": "إجمالي ساعات التصاريح", "عدد الأيام": permitH });
  const ws2 = X.utils.json_to_sheet(sum); ws2["!cols"] = [{ wch: 24 }, { wch: 12 }];
  [ws1, ws2].forEach((w) => (w["!views"] = [{ RTL: true }]));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws1, "موقف " + MONTHS[m - 1]); X.utils.book_append_sheet(wb, ws2, "ملخص");
  wb.Workbook = { Views: [{ RTL: true }] };
  X.writeFile(wb, "dakhli-mawqef-" + y + "-" + String(m).padStart(2, "0") + ".xlsx"); closeSheet(); toast("الملف اتنزل");
}

// ---------- PWA ----------
let deferred = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; $("#installBtn").classList.remove("hidden"); });
$("#installBtn").addEventListener("click", async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $("#installBtn").classList.add("hidden"); });
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.navigator.standalone;
if (isIOS && localStorage.getItem("dakhli_ios_hint") !== "0") { $("#iosHint").classList.remove("hidden"); $("#installBtn").classList.remove("hidden"); $("#installBtn").onclick = () => $("#iosHint").classList.remove("hidden"); }
$("#iosHintX").addEventListener("click", () => { $("#iosHint").classList.add("hidden"); localStorage.setItem("dakhli_ios_hint", "0"); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
window.addEventListener("online", () => S.data && load());

(() => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap"; document.head.appendChild(l); })();
boot();
