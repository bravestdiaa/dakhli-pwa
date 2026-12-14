// دخلي — forecast engine, ported verbatim from the offline salary_forecast program (pay rules only, no personal data).
// Usage: const F = makeForecast({ settings, events, history, prodActual, today });  F.simulateYear(y, m, months)
export const MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
export function makeForecast(input) {
  const settings0 = input.settings;
  const state = { settings: settings0, events: {}, predY: 2026, predM: 12 };
  (input.events || []).forEach(function (e) { state.events[e.d] = { t: (e.t || []).slice(), h: e.h || null, n: e.n || "" }; });
  const HISTORY = input.history || [];
  const PROD_ACTUAL = input.prodActual || {};
  const SNAPSHOT_DATE = settings0.snapshotDate;
  const TODAY = input.today || null;
    function r2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

    function r10(n) { return Math.round(n / 10) * 10; }

    function monthsBetween(y1, m1, y2, m2) { return (y2 - y1) * 12 + (m2 - m1); }

    function prevMonth(y, m) { return m === 1 ? { y: y - 1, m: 12 } : { y: y, m: m - 1 }; }

    function ymKey(y, m) { return y + "-" + String(m).padStart(2, "0"); }

    function parseISO(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }

    function iso(dt) {
      return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
    }

    function countLeave(year, month, kinds) {
      let n = 0;
      Object.keys(state.events).forEach(function (d) {
        const dt = parseISO(d);
        if (dt.getFullYear() === year && dt.getMonth() + 1 === month) {
          const t = state.events[d].t || [];
          if (t.some(function (x) { return kinds.indexOf(x) >= 0; })) n += 1;
        }
      });
      return n;
    }

    function countCasualYear(year) {
      let n = 0;
      Object.keys(state.events).forEach(function (d) {
        const dt = parseISO(d);
        if (dt.getFullYear() === year) {
          const t = state.events[d].t || [];
          if (t.indexOf("عارضة") >= 0) n += 1;
        }
      });
      return n;
    }

    function countAnnualInYear(year) {
      let n = 0;
      Object.keys(state.events).forEach(function (d) {
        const dt = parseISO(d);
        if (dt.getFullYear() === year) {
          const t = state.events[d].t || [];
          if (t.indexOf("اعتيادي") >= 0) n += 1;
        }
      });
      return n;
    }

    function leaveItems(settings, leaveDays) {
      const factor = Number(settings.bonusFactor) || 1;
      const takhassusDay = settings.takhassus / 30;
      const leaveDed = r2(takhassusDay * leaveDays);
      const prodCut = r2((settings.prodNormal / 30) * leaveDays * factor);
      const extraCut = r2((settings.extraNormal / 30) * leaveDays * factor);
      return {
        leaveDays: leaveDays,
        factor: factor,
        leaveDed: leaveDed,
        prod: r2(settings.prodNormal - prodCut),
        extra: r2(settings.extraNormal - extraCut),
        prodCut: prodCut,
        extraCut: extraCut,
        prodNormal: settings.prodNormal,
        extraNormal: settings.extraNormal
      };
    }

    function predict(y, m, settings) {
      const prev = prevMonth(y, m);
      const leaveDays = countLeave(prev.y, prev.m, ["عارضة", "مرضي"]);
      const casualDays = countLeave(prev.y, prev.m, ["عارضة"]);
      const sickDays = countLeave(prev.y, prev.m, ["مرضي"]);
      const L = leaveItems(settings, leaveDays);
      const takafol = settings.takafol == null ? r2(settings.basic / 30) : settings.takafol;
      const earnings = [
        ["الأجر الأساسي الحسابي", settings.basic, "fixed"],
        ["علاوة اجتماعية وإضافية", settings.social, "fixed"],
        ["علاوة خاصة 2014", settings.spec2014, "fixed"],
        ["علاوة خاصة 2015", settings.spec2015, "fixed"],
        ["علاوة غلاء معيشة", settings.galaa, "fixed"],
        ["حافز إنتاج عام", L.prod, L.prodCut ? "est" : "fixed"],
        ["حافز إنتاج إضافي", L.extra, L.extraCut ? "est" : "fixed"],
        ["المنحة الشهرية", settings.grant, "fixed"],
        ["بدل تمثيل إدارة عليا", settings.tamtheel, "fixed"],
        ["بدل وجبة", settings.meal, "fixed"],
        ["مصروفات مكتب", settings.office, "fixed"],
        ["بدل انتقال", settings.transport, "var"],
        ["بدل تخصص", settings.takhassus, "fixed"],
        ["حافز خبرة", settings.khobra, "fixed"],
        ["حافز شهري 2019", settings.h2019, "fixed"],
        ["حافز شهري 2020", settings.h2020, "fixed"],
        ["حافز شهري 2021", settings.h2021, "fixed"],
        ["حافز شهري 2022", settings.h2022, "fixed"],
        ["حافز شهري 2023", settings.h2023, "fixed"],
        ["حافز شهري 2024", settings.h2024, "fixed"],
        ["حافز شهري 2025", settings.h2025, "fixed"],
        ["حافز شهري 2026", settings.h2026, "fixed"]
      ];
      const loans = loanPayments(settings, y, m);
      const deds = [
        ["اشتراك جمعية الحج والعمرة", settings.hajj, "fixed"],
        ["اشتراك معاش تكميلي", settings.suppPension, "fixed"],
        ["اشتراك نقابة الشركة", settings.union, "fixed"],
        ["بدل وجبة منصرف بالزيادة", settings.mealOver, "var"],
        ["تكافل العلاج الأسري", takafol, "fixed"],
        ["خصم بدل تخصص (إجازات - مرضي)", L.leaveDed, L.leaveDed ? "est" : "fixed"],
        ["خطوط كليك بيزنس", settings.clic, "var"],
        ["صندوق دعم الإعاقة", settings.disability, "fixed"],
        ["صندوق رعاية أسر الشهداء", settings.martyr, "var"],
        ["صندوق زمالة", settings.zmala, "fixed"],
        ["ضريبة دمغة نسبية", settings.stamp, "var"],
        ["مساهمة العامل في علاج المعاشات", settings.treatPension, "fixed"],
        ["مساهمة تكافلية للعلاج الأسري", settings.takafolShare, "var"],
        ["مساهمة مكافأة نهاية الخدمة", settings.eos, "fixed"],
        ["تأمينات", settings.insurance, "fixed"],
        ["ضرائب", settings.tax, "var"]
      ];
      loans.forEach(function (ln) {
        if (ln.pay) deds.push([ln.name, ln.pay, "fixed"]);
      });
      const gross = r2(earnings.reduce(function (s, x) { return s + (Number(x[1]) || 0); }, 0));
      const dedTotal = r2(deds.reduce(function (s, x) { return s + (Number(x[1]) || 0); }, 0));
      const netRaw = r2(gross - dedTotal);
      const net = r10(netRaw);
      const full = leaveItems(settings, 0);
      const fullGross = r2(gross - L.prod - L.extra + full.prod + full.extra);
      const fullDed = r2(dedTotal - L.leaveDed);
      const fullNetRaw = r2(fullGross - fullDed);
      const fullNet = r10(fullNetRaw);
      const annualUsed = countAnnualInYear(y <= 2026 ? 2026 : y);
      /* remaining for calendar year of the leftover (2026 leftover paid Feb 2027). If predicting late 2026, year=2026 */
      const yearForBal = (y === 2027 && m <= 2) ? 2026 : (m === 12 || m <= 11 ? (y === 2027 ? 2026 : y) : y);
      /* balances always for the open calendar year: if we're still in 2026, use 2026; from Jan 2027 new year */
      const today = new Date();
      const balYear = (state.predY === 2027 && state.predM >= 1 && today.getFullYear() >= 2027) ? 2027 : 2026;
      /* simpler: remaining of year Y = entitlement - used in year Y. Show 2026 if viewing Dec 2026 / Feb 2027 cash. */
      const cashYear = (y > 2026 || (y === 2027)) ? 2026 : y;
      /* If user is planning 2027 after renewal, show 2027 usage separately. For the main cash card we care about leftover 2026 until Feb 2027. */
      const annualUsed2026 = countAnnualInYear(2026);
      const casualUsed2026 = countCasualYear(2026);
      const remainAnnual = settings.annualEntitlement - annualUsed2026;
      const remainCasual = settings.casualEntitlement - casualUsed2026;
      const basicInt = Math.floor(settings.basic);
      const cash30 = r2((basicInt / 30) * Math.max(0, remainAnnual));
      const cash22 = r2((basicInt / 22) * Math.max(0, remainAnnual));
      return {
        y: y, m: m, prev: prev, L: L, casualDays: casualDays, sickDays: sickDays,
        earnings: earnings, deds: deds, loans: loans,
        gross: gross, dedTotal: dedTotal, netRaw: netRaw, net: net,
        fullNet: fullNet, fullNetRaw: fullNetRaw, reduction: r2(fullNet - net),
        remainAnnual: remainAnnual, remainCasual: remainCasual,
        annualUsed2026: annualUsed2026, casualUsed2026: casualUsed2026,
        cash30: cash30, cash22: cash22, basicInt: basicInt, takafol: takafol
      };
    }

    function arDate(isoStr) {
      if (!isoStr) return "";
      const p = String(isoStr).split("-");
      return Number(p[2]) + " " + MONTHS[Number(p[1]) - 1] + " " + p[0];
    }

    function dateAddDay(y, m, day) {
      const dim = new Date(y, m, 0).getDate();
      return y + "-" + String(m).padStart(2, "0") + "-" + String(Math.min(day, dim)).padStart(2, "0");
    }

    function actualProd(y, m) {
      const k = ymKey(y, m);
      if (PROD_ACTUAL[k] != null) return Number(PROD_ACTUAL[k]);
      return predict(y, m, state.settings).L.prod;
    }

    function quarterMonths(y, m) {
      if (m === 1) return [{ y: y - 1, m: 10 }, { y: y - 1, m: 11 }, { y: y - 1, m: 12 }];
      if (m === 4) return [{ y: y, m: 1 }, { y: y, m: 2 }, { y: y, m: 3 }];
      if (m === 7) return [{ y: y, m: 4 }, { y: y, m: 5 }, { y: y, m: 6 }];
      if (m === 10) return [{ y: y, m: 7 }, { y: y, m: 8 }, { y: y, m: 9 }];
      return [];
    }

    function isQuarterMonth(m) { return m === 1 || m === 4 || m === 7 || m === 10; }

    function quarterDay(m) { return m === 1 ? 5 : m === 4 ? 7 : m === 7 ? 8 : 6; }

    function casualSickInRange(y1, m1, d1, y2, m2, d2) {
      const a = new Date(y1, m1 - 1, d1), b = new Date(y2, m2 - 1, d2);
      let n = 0, days = [];
      Object.keys(state.events).forEach(function (ds) {
        const t = state.events[ds].t || [];
        if (t.indexOf("عارضة") < 0 && t.indexOf("مرضي") < 0) return;
        const dt = parseISO(ds);
        if (dt >= a && dt <= b) { n++; days.push(ds); }
      });
      return { n: n, days: days };
    }

    function grantCore(y, m, settings) {
      const basic = settings.basic;
      const holiday = Number(settings.grantHoliday) || 0;
      const takafol = r2(basic / 30);
      const earn = [
        ["منحة الوزير", basic],
        ["100٪ أجر أساسي (أعياد ومناسبات)", holiday]
      ];
      const deds = [
        ["اشتراك معاش تكميلي", Number(settings.grantSuppPension) || 0],
        ["تكافل العلاج الأسري", takafol],
        ["صندوق رعاية أسر الشهداء", Number(settings.grantMartyr) || 0],
        ["مساهمة العامل في علاج المعاشات", Number(settings.grantTreat) || 0],
        ["مساهمة تكافلية للعلاج الأسري", Number(settings.grantTakafolShare) || 0],
        ["مساهمة مكافأة نهاية الخدمة", Number(settings.grantEos) || 0]
      ];
      const oneOff = Number(settings.grantOneOff) || 0;
      if (oneOff > 0) deds.push(["خصم لمرة واحدة (مثل مقدم حجز مصايف)", oneOff]);
      const gross = r2(basic + holiday);
      const coreDed = r2(deds.reduce(function (s, x) { return s + x[1]; }, 0));
      return { y: y, m: m, earn: earn, coreDeds: deds, gross: gross, coreDed: coreDed, takafol: takafol, date: dateAddDay(y, m, settings.grantDay || 12), kind: "منحة", name: "منحة الوزير", conf: "عالي للإجمالي، متوسط للصافي", loanSpec: { school: 1, ramadan: 1, adha: 1, matrouh: 1 } };
    }

    function quarterlyCore(y, m, settings) {
      const months = quarterMonths(y, m);
      const parts = months.map(function (mm) {
        const prod = actualProd(mm.y, mm.m);
        return { label: MONTHS[mm.m - 1] + " " + mm.y, prod: r2(prod), known: PROD_ACTUAL[ymKey(mm.y, mm.m)] != null };
      });
      const majma = r2(parts.reduce(function (s, x) { return s + x.prod; }, 0));
      const plan = Number(settings.planSettlement) || 0;
      const takafol = r2(2 * settings.basic / 30);
      const earn = [
        ["تسوية الخطة الربع سنوية", plan, "est"],
        ["حافز إنتاج عام مجمع", majma, parts.every(function (x) { return x.known; }) ? "fixed" : "est"]
      ];
      const deds = [
        ["تكافل العلاج الأسري (صرفيات متغيرة)", takafol],
        ["صندوق رعاية أسر الشهداء", Number(settings.qMartyr) || 0],
        ["مساهمة تكافلية للعلاج الأسري", 3]
      ];
      const gross = r2(plan + majma);
      const coreDed = r2(deds.reduce(function (s, x) { return s + x[1]; }, 0));
      return { y: y, m: m, parts: parts, majma: majma, plan: plan, takafol: takafol, earn: earn, coreDeds: deds, gross: gross, coreDed: coreDed, date: dateAddDay(y, m, quarterDay(m)), kind: "ربع", name: "الحافز الربع سنوي", conf: "عالي للمجمع، متوسط لتسوية الخطة", loanSpec: { school: 1, ramadan: 2, adhaFixed: 750, matrouh: 2 } };
    }

    function peakCore(y, settings) {
      const basic = settings.basic;
      const gross = r2(basic * (Number(settings.peakMultiple) || 3));
      const leave = casualSickInRange(y, 1, 1, y, 4, 9);
      const leaveDed = r2((basic / 30) * leave.n);
      const takafol = r2(2 * basic / 30);
      const deds = [
        ["تكافل العلاج الأسري (صرفيات متغيرة)", takafol],
        ["خصم الذروة إجازات", leaveDed],
        ["صندوق رعاية أسر الشهداء", Number(settings.peakMartyr) || 0],
        ["مساهمة تكافلية للعلاج الأسري", 1]
      ];
      const coreDed = r2(deds.reduce(function (s, x) { return s + x[1]; }, 0));
      return { y: y, m: 4, gross: gross, leave: leave, leaveDed: leaveDed, takafol: takafol, coreDeds: deds, coreDed: coreDed, earn: [["مكافأة إنتاج خاصة (ذروة)", gross]], date: dateAddDay(y, 4, 9), kind: "ذروة", name: "مكافأة الذروة", conf: "متوسط (ظهر مرة واحدة في أبريل 2026)", loanSpec: {} };
    }

    function profitsCores(y, settings) {
      const g1 = Number(settings.profit1Gross) || 0;
      const g2 = Number(settings.profit2Gross) || 0;
      const takafol = r2(6 * settings.basic / 30);
      const treat1 = r2(g1 * 0.0125);
      const eos1 = r2(g1 * 0.01);
      const death = Number(settings.profitDeath) || 0;
      const martyr1 = Number(settings.profitMartyr1) || 0;
      const d1 = [
        ["تكافل العلاج الأسري (صرفيات متغيرة)", takafol],
        ["صندوق رعاية أسر الشهداء", martyr1],
        ["مخصص حالات الوفاة معاش تكميلي", death],
        ["مساهمة العامل في علاج المعاشات", treat1],
        ["مساهمة تكافلية للعلاج الأسري", 2],
        ["مساهمة مكافأة نهاية الخدمة", eos1]
      ];
      const core1 = r2(d1.reduce(function (s, x) { return s + x[1]; }, 0));
      const treat2 = r2(g2 * 0.0125);
      const eos2 = r2(g2 * 0.01);
      const d2 = [
        ["صندوق رعاية أسر الشهداء", Number(settings.profitMartyr2) || 0],
        ["مساهمة العامل في علاج المعاشات", treat2],
        ["مساهمة مكافأة نهاية الخدمة", eos2]
      ];
      const core2 = r2(d2.reduce(function (s, x) { return s + x[1]; }, 0));
      const p1 = { y: y, m: 9, date: dateAddDay(y, 9, 9), gross: g1, coreDeds: d1, coreDed: core1, earn: [["مكافأة الجمعية العمومية / التوزيع النقدي (سيناريو)", g1]], kind: "أرباح", name: "الأرباح (دفعة 1)", conf: "سيناريو من مبالغ 2026", loanSpec: { school: 4, ramadan: 8, adhaFixed: 750, matrouh: 3 }, treat: treat1, eos: eos1, takafol: takafol };
      const p2 = { y: y, m: 9, date: dateAddDay(y, 9, 21), gross: g2, coreDeds: d2, coreDed: core2, earn: [["مكافأة الجمعية العمومية (استكمال — سيناريو)", g2]], kind: "أرباح", name: "استكمال الأرباح", conf: "سيناريو من مبالغ 2026", loanSpec: {}, treat: treat2, eos: eos2 };
      return { p1: p1, p2: p2 };
    }

    function leaveCashCore(y, settings) {
      const year = y - 1;
      const used = countAnnualInYear(year);
      const rem = Math.max(0, settings.annualEntitlement - used);
      const basicInt = Math.floor(settings.basic);
      const cash30 = r2((basicInt / 30) * rem);
      const cash22 = r2((basicInt / 22) * rem);
      return { y: y, m: 2, year: year, remain: rem, used: used, cash30: cash30, cash22: cash22, gross: cash30, coreDed: 0, coreDeds: [], earn: [["تسوية مقابل نقدي الإجازات (الأرجح على 30 يوم)", cash30]], date: dateAddDay(y, 2, 5), kind: "نقدي", name: "بدل نقدي الإجازات", conf: "متوسط (15 أو 11 يوم في تسوية 2026)", loanSpec: {} };
    }

    function salaryCore(y, m, settings) {
      const p = predict(y, m, settings);
      const loanNames = (settings.loans || []).map(function (ln) { return ln.name; });
      const isLoan = function (name) {
        /* exact / specific only — do not let "تأمينات مدة سابقة" swallow the "تأمينات" line */
        if (name.indexOf("سلفة") >= 0 || name.indexOf("مطروح") >= 0 || name.indexOf("مدة سابقة") >= 0) return true;
        return loanNames.some(function (n) { return name === n; });
      };
      const earn = (p.earnings || p.earn || []).map(function (x) { return [x[0], x[1]]; });
      const coreDeds = (p.deds || []).filter(function (x) { return !isLoan(x[0]); }).map(function (x) { return [x[0], x[1]]; });
      const coreDed = r2(coreDeds.reduce(function (s, x) { return s + (Number(x[1]) || 0); }, 0));
      return { y: y, m: m, date: dateAddDay(y, m, settings.salaryDay || 23), gross: p.gross, coreDed: coreDed, coreDeds: coreDeds, earn: earn, kind: "مرتب", name: "المرتب", conf: "تقدير", loanSpec: { prior: 1, school: 1, ramadan: 1, adha: 1, matrouh: 1 }, salary: p };
    }

    function cloneLoans(settings) {
      return (settings.loans || []).map(function (ln) {
        return { id: ln.id, name: ln.name, amount: Number(ln.amount) || 0, balance: Number(ln.balance) || 0 };
      });
    }

    function applyLoans(loans, spec) {
      const deds = [];
      if (!spec) return deds;
      loans.forEach(function (ln) {
        let want = 0;
        /* assumption: «مرسى مطروح مؤجر» is taken on the same pay types, same multiples, as «مرسى مطروح شقق هيئة» */
        const key = ln.id === "matrouhRent" ? "matrouh" : ln.id;
        if (ln.id === "adha" && spec.adhaFixed) want = Number(spec.adhaFixed);
        else if (spec[key]) want = r2(ln.amount * spec[key]);
        if (want <= 0 || ln.balance <= 0) return;
        const pay = r2(Math.min(ln.balance, want));
        ln.balance = r2(ln.balance - pay);
        deds.push([ln.name, pay]);
      });
      return deds;
    }

    function finalizePay(core, loanDeds) {
      const allDeds = (core.coreDeds || []).concat(loanDeds || []);
      const loanTotal = r2((loanDeds || []).reduce(function (s, x) { return s + (Number(x[1]) || 0); }, 0));
      const dedTotal = r2((core.coreDed || 0) + loanTotal);
      const netRaw = r2(core.gross - dedTotal);
      const out = Object.assign({}, core);
      out.loanDeds = loanDeds || [];
      out.deds = allDeds;
      out.dedTotal = dedTotal;
      out.netRaw = netRaw;
      out.net = r10(netRaw);
      return out;
    }

    function listPaysInRange(fromY, fromM, months, settings) {
      const list = [];
      for (let i = 0; i < months; i++) {
        let y = fromY, m = fromM + i;
        while (m > 12) { m -= 12; y++; }
        list.push(grantCore(y, m, settings));
        if (isQuarterMonth(m)) list.push(quarterlyCore(y, m, settings));
        if (m === 4 && settings.includePeak !== false) list.push(peakCore(y, settings));
        if (m === 2) list.push(leaveCashCore(y, settings));
        if (m === 9 && settings.includeProfitsScenario !== false) {
          const pr = profitsCores(y, settings);
          list.push(pr.p1);
          list.push(pr.p2);
        }
        list.push(salaryCore(y, m, settings));
      }
      list.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      return list;
    }

    function simulateYear(fromY, fromM, months, settings) {
      const loans = cloneLoans(settings);
      return listPaysInRange(fromY, fromM, months, settings).map(function (core) {
        /* a منحة that already has an actual payslip on/before the snapshot is shown as the actual payslip, not a forecast */
        if (core.kind === "منحة") {
          const ym = ymKey(core.y, core.m);
          const act = HISTORY.filter(function (x) { return x.kind === "منحة الوزير" && x.ym === ym && x.date <= SNAPSHOT_DATE && x.E && x.E.length; })[0];
          if (act) {
            const aDeds = act.Ded.map(function (d) { return [d.name, d.amt]; });
            return Object.assign({}, core, { date: act.date, gross: act.G, earn: act.E.map(function (e) { return [e.name, e.amt]; }), coreDeds: aDeds, deds: aDeds, loanDeds: [], coreDed: act.D, dedTotal: act.D, netRaw: act.N, net: act.N, actual: true, conf: "فعلي (قسيمة " + act.date + ")" });
          }
        }
        const loanDeds = (core.date > SNAPSHOT_DATE) ? applyLoans(loans, core.loanSpec) : [];
        return finalizePay(core, loanDeds);
      });
    }

    function groupYear(pays, fromY, fromM, months) {
      const items = [];
      for (let i = 0; i < months; i++) {
        let y = fromY, m = fromM + i;
        while (m > 12) { m -= 12; y++; }
        const monthPays = pays.filter(function (p) { return p.y === y && p.m === m; });
        const total = monthPays.reduce(function (s, x) { return s + (x.net || 0); }, 0);
        items.push({ y: y, m: m, label: MONTHS[m - 1] + " " + y, pays: monthPays, total: total });
      }
      return items;
    }

    function nextUpcoming(pays) {
      const today = TODAY || iso(new Date());
      for (let i = 0; i < pays.length; i++) {
        if (pays[i].date > today) return pays[i];
      }
      return pays[0];
    }

    function loanPayments(settings, salaryY, salaryM) {
      /* snapshot balances are AFTER snapshot month payment.
         For a salary month after the snapshot, apply (delta) prior payments first, then this month. */
      const delta = monthsBetween(settings.snapshotYear, settings.snapshotMonth, salaryY, salaryM) + (settings.snapshotPendingSalary ? 1 : 0);
      return (settings.loans || []).map(function (ln) {
        let bal = Number(ln.balance) || 0;
        const amt = Number(ln.amount) || 0;
        /* consume installments already passed after the snapshot, before this salary month */
        const prior = Math.max(0, delta - 1);
        for (let i = 0; i < prior && bal > 0; i++) bal = r2(Math.max(0, bal - amt));
        let pay = 0;
        if (delta >= 1) {
          pay = bal <= 0 ? 0 : r2(Math.min(bal, amt));
          bal = r2(Math.max(0, bal - pay));
        } else if (delta === 0) {
          /* predicting the snapshot month itself: the installment already in the snapshot was paid that month */
          pay = amt;
          /* balance shown is after payment */
        } else {
          /* past months before snapshot: show current installment as an estimate */
          pay = amt;
        }
        return { id: ln.id, name: ln.name, amount: amt, pay: pay, balanceAfter: delta >= 1 ? bal : ln.balance };
      });
    }
  return { state, simulateYear: function (y, m, n) { return simulateYear(y, m, n, state.settings); }, predict: function (y, m) { return predict(y, m, state.settings); },
    groupYear, nextUpcoming, countCasualYear, countAnnualInYear, countLeave, leaveItems, loanPayments: function (y, m) { return loanPayments(state.settings, y, m); },
    peakCore: function (y) { return peakCore(y, state.settings); }, finalizePay, arDate, r2, r10, iso, SNAPSHOT_DATE };
}
