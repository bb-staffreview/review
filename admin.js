/* 評比管理後台：白名單帳號登入（Email＋密碼），看進度、看內容、匯出 Word、管理名單與管理者 */
const CFG = window.SR_CONFIG;
const sb = supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey);
const $ = s => document.querySelector(s);
const app = $("#app");
const D = {cycle:null, people:[], pairs:[], resp:[], admins:[]};
let tab = "progress", sel = null, anon = false;

function el(tag, attrs = {}, ...kids){
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)){
    if (v == null || v === false) continue;
    if (k === "class") n.className = v; else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(k));
  return n;
}
const nameOf = id => D.people.find(p => p.id === id)?.name || "?";
const respOf = (kind, rater, ratee) => D.resp.find(r => r.kind === kind && r.rater_id === rater && r.ratee_id === ratee);
const KIND = {self:"自評", down:"主管評同工", up:"同工評主管"};
const fmt = t => { const d = new Date(t); return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}` };
const avg = a => { const v = a.filter(x => typeof x === "number"); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null };
const f1 = x => x == null ? "—" : x.toFixed(1);
function toast(msg){ const t = el("div", {class:"card", style:"position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:9;margin:0", text:msg}); document.body.append(t); setTimeout(()=>t.remove(), 2500) }

/* ---------- 登入 ---------- */
// 按鈕按下後立刻變成「處理中…」並停用，結果用醒目的提示框顯示
async function withBusy(btn, label, fn){
  const old = btn.textContent; btn.disabled = true; btn.textContent = label;
  try { return await fn() } finally { btn.disabled = false; btn.textContent = old }
}
function msgBox(){ const n = el("div", {class:"msg", role:"status", "aria-live":"polite", hidden:true});
  n.show = (text, kind) => { n.hidden = false; n.className = "msg " + (kind || ""); n.textContent = text }; return n }
const adminUrl = () => location.origin + location.pathname;
const pwOk = v => v.length >= 6;

function viewLogin(mode = "login", preset = ""){
  const email = el("input", {type:"email", autocomplete:"username", placeholder:"Email", value: preset || null});
  const pw = el("input", {type:"password", autocomplete: mode === "signup" ? "new-password" : "current-password", placeholder: mode === "signup" ? "自己設定一組密碼（至少 6 碼）" : "密碼"});
  const note = msgBox();
  const sw = (m, t) => el("button", {class:"btn link", type:"button", onclick:()=>viewLogin(m, email.value.trim())}, t);
  const card = el("div", {class:"card", style:"max-width:420px;margin:40px auto"});
  if (mode === "login"){
    const go = el("button", {class:"btn primary", type:"button", style:"width:100%"}, "登入");
    go.onclick = () => withBusy(go, "登入中…", async ()=>{
      if (!email.value.trim() || !pw.value) return note.show("請輸入 Email 和密碼", "warn");
      const {error} = await sb.auth.signInWithPassword({email: email.value.trim(), password: pw.value});
      if (error) return note.show("登入失敗：Email 或密碼不對。第一次使用請按下面「第一次使用：設定密碼」。", "warn");
      note.show("登入成功，載入中…", "ok"); start();
    });
    pw.addEventListener("keydown", ev => { if (ev.key === "Enter") go.click() });
    card.append(el("h2", {text:"管理者登入"}), el("p", {class:"muted small", text:"只有管理者白名單裡的帳號可以進入。"}),
      el("div", {class:"field"}, email), el("div", {class:"field"}, pw), go, note,
      el("p", {class:"small center"}, sw("signup", "第一次使用：設定密碼"), "｜", sw("forgot", "忘記密碼")));
  } else if (mode === "signup"){
    const go = el("button", {class:"btn primary", type:"button", style:"width:100%"}, "設定密碼並寄出確認信");
    go.onclick = () => withBusy(go, "寄送中…", async ()=>{
      const e = email.value.trim();
      if (!e) return note.show("請輸入 Email", "warn");
      if (!pwOk(pw.value)) return note.show("密碼至少 6 碼", "warn");
      const {data, error} = await sb.auth.signUp({email: e, password: pw.value, options:{emailRedirectTo: adminUrl()}});
      if (error) return note.show("設定失敗：" + error.message, "warn");
      if (data?.session){ note.show("設定完成，登入中…", "ok"); return start() }
      if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0)
        return note.show("這個 Email 已經有帳號了。請改按「忘記密碼」重新設定密碼。", "warn");
      note.show(`已寄出確認信到 ${e}。請到信箱點信裡的確認連結（信是英文的，標題類似 Confirm Your Signup），完成後回到這頁用剛剛設定的密碼登入。`, "ok");
    });
    card.append(el("h2", {text:"第一次使用：設定密碼"}),
      el("p", {class:"muted small", text:"輸入你的 Email，自己設定一組密碼。系統會寄一封確認信，點信裡的連結確認後，就能用這組密碼登入。"}),
      el("div", {class:"field"}, email), el("div", {class:"field"}, pw), go, note, el("p", {class:"small center"}, sw("login", "‹ 回到登入")));
  } else {
    const go = el("button", {class:"btn primary", type:"button", style:"width:100%"}, "寄出重設密碼信");
    go.onclick = () => withBusy(go, "寄送中…", async ()=>{
      const e = email.value.trim(); if (!e) return note.show("請輸入 Email", "warn");
      const {error} = await sb.auth.resetPasswordForEmail(e, {redirectTo: adminUrl()});
      if (error) return note.show("寄送失敗：" + error.message + "（同一個 Email 一小時內只能寄幾次，請稍後再試）", "warn");
      note.show(`已寄出到 ${e}。請到信箱點信裡的連結（英文信，標題類似 Reset Your Password），會回到這個後台讓你設定新密碼。`, "ok");
    });
    card.append(el("h2", {text:"忘記密碼"}),
      el("p", {class:"muted small", text:"輸入 Email，系統會寄一封信。點信裡的連結後，會直接開到設定新密碼的畫面。"}),
      el("div", {class:"field"}, email), go, note, el("p", {class:"small center"}, sw("login", "‹ 回到登入")));
  }
  app.replaceChildren(card);
}
function viewNewPassword(){
  const pw = el("input", {type:"password", autocomplete:"new-password", placeholder:"新密碼（至少 6 碼）"});
  const pw2 = el("input", {type:"password", autocomplete:"new-password", placeholder:"再輸入一次"});
  const note = msgBox();
  const go = el("button", {class:"btn primary", type:"button", style:"width:100%"}, "儲存新密碼");
  go.onclick = () => withBusy(go, "儲存中…", async ()=>{
    if (!pwOk(pw.value)) return note.show("密碼至少 6 碼", "warn");
    if (pw.value !== pw2.value) return note.show("兩次輸入的密碼不一樣", "warn");
    const {error} = await sb.auth.updateUser({password: pw.value});
    if (error) return note.show("儲存失敗：" + error.message, "warn");
    note.show("新密碼已設定，之後用 Email＋這組密碼登入。", "ok");
    history.replaceState(null, "", adminUrl()); setTimeout(start, 1200);
  });
  app.replaceChildren(el("div", {class:"card", style:"max-width:420px;margin:40px auto"}, el("h2", {text:"設定新密碼"}),
    el("div", {class:"field"}, pw), el("div", {class:"field"}, pw2), go, note));
}

/* ---------- 讀資料 ---------- */
async function loadAll(){
  const [c, p, pr, r, a] = await Promise.all([
    sb.from("sr_cycles").select("*").eq("id", CFG.cycle).maybeSingle(),
    sb.from("sr_people").select("*").order("sort").order("id"),
    sb.from("sr_pairs").select("*").eq("cycle", CFG.cycle),
    sb.from("sr_responses").select("*").eq("cycle", CFG.cycle),
    sb.from("sr_admins").select("*").order("created_at")]);
  const err = [c, p, pr, r, a].find(x => x.error);
  if (err) throw err.error;
  D.cycle = c.data; D.people = p.data; D.pairs = pr.data; D.resp = r.data; D.admins = a.data;
}
let busy = false;
async function start(){
  if (busy) return; busy = true;
  try { await startInner() } finally { busy = false }
}
async function startInner(){
  const {data:{session}} = await sb.auth.getSession();
  if (!session) return viewLogin();
  $("#who").replaceChildren(session.user.email, " ", el("button", {class:"btn link", type:"button", onclick: async ()=>{ await sb.auth.signOut(); location.reload() }}, "登出"));
  const {data: ok} = await sb.rpc("sr_is_admin");
  if (!ok){ app.replaceChildren(el("div", {class:"card"}, el("h2", {text:"這個帳號不在管理者名單裡"}), el("p", {class:"muted", text:"請請現有管理者在「管理者」分頁把你的 Email 加進來，再重新整理。"}))); return }
  try { await loadAll() } catch(e){ app.replaceChildren(el("div", {class:"card err", text:"讀取失敗：" + e.message})); return }
  render();
}

/* ---------- 任務計算 ---------- */
function tasksOf(pid){
  const p = D.people.find(x => x.id === pid), t = [];
  if (p?.self_required) t.push({kind:"self", rater:pid, ratee:pid});
  D.pairs.filter(x => x.rater_id === pid).forEach(x => t.push({kind:x.kind, rater:pid, ratee:x.ratee_id}));
  return t.map(x => ({...x, r: x.kind === "self" ? (D.resp.find(r => r.kind === "self" && r.rater_id === pid && r.locked) || null) : respOf(x.kind, x.rater, x.ratee)}));
}
const doneR = r => r && r.locked;
const selfCount = pid => D.resp.filter(r => r.kind === "self" && r.rater_id === pid && r.locked).length;
const selfLabel = r => "自評" + (r.meta?.dept ? `（${r.meta.dept}）` : (r.slot || 1) > 1 ? `（第 ${r.slot} 份）` : "");
const metaLabel = m => m.label.split("（")[0];

/* ---------- 主畫面 ---------- */
function render(){
  const tabs = [["progress","填寫進度"],["person","個人報告"],["export","匯出"],["roster","名單設定"],["admins","管理者"]];
  const body = {progress:viewProgress, person:viewPerson, export:viewExport, roster:viewRoster, admins:viewAdmins}[tab]();
  app.replaceChildren(
    el("div", {class:"row"}, el("h2", {style:"margin:0;flex:1", text:D.cycle?.title || "評比"}),
      el("span", {class:"muted small", text:`截止 ${D.cycle ? fmt(D.cycle.deadline) : ""}${D.cycle && !D.cycle.open ? "（已關閉）" : ""}`}),
      el("button", {class:"btn", type:"button", onclick: async ()=>{ await loadAll(); render(); toast("已更新") }}, "重新整理")),
    el("div", {class:"tabs", role:"tablist"}, tabs.map(([k, l]) => el("button", {type:"button", "aria-pressed":String(tab === k), onclick:()=>{ tab = k; render() }}, l))),
    body);
}

function viewProgress(){
  const act = D.people.filter(p => p.active);
  let all = 0, done = 0;
  const rows = act.map(p => {
    const t = tasksOf(p.id); all += t.length; const d = t.filter(x => doneR(x.r)).length; done += d;
    const cell = kind => { const k = t.filter(x => x.kind === kind); if (!k.length) return el("td", {class:"no", text:"—"});
      const dd = k.filter(x => doneR(x.r)).length; return el("td", {class: dd === k.length ? "ok" : "", text: kind === "self" ? (dd ? "✓" + (selfCount(p.id) > 1 ? ` ×${selfCount(p.id)}` : "") : "未交") : `${dd}/${k.length}`}) };
    return {p, d, n:t.length, tr: el("tr", {}, el("td", {}, el("button", {class:"btn link", type:"button", onclick:()=>{ sel = p.id; tab = "person"; render() }}, p.name)),
      cell("self"), cell("up"), cell("down"), el("td", {class: d === t.length ? "ok" : "", text: d === t.length ? "全部完成" : `${d}/${t.length}`}))};
  });
  const pending = rows.filter(r => r.d < r.n);
  const pendText = pending.map(r => { const t = tasksOf(r.p.id).filter(x => !doneR(x.r));
    return `${r.p.name}：` + t.map(x => x.kind === "self" ? "自評" : `${x.kind === "up" ? "評主管" : "評同工"}（${nameOf(x.ratee)}）`).join("、") }).join("\n");
  return el("div", {},
    el("div", {class:"card"}, el("h3", {text:`整體進度：${done}/${all} 份（${all ? Math.round(100 * done / all) : 0}%）`}),
      el("div", {class:"bar"}, el("i", {style:`width:${all ? 100 * done / all : 0}%`})),
      el("p", {class:"small muted", text:`還沒完成的同工 ${pending.length} 位。可以複製下面的名單貼到 LINE 提醒。`}),
      el("button", {class:"btn", type:"button", onclick: async ()=>{ try { await navigator.clipboard.writeText("【年度評比提醒】截止 " + fmt(D.cycle.deadline) + "\n" + pendText); toast("已複製未完成名單") } catch(e){ prompt("請複製：", pendText) } }}, "複製未完成名單")),
    el("div", {class:"card tw"}, el("table", {}, el("thead", {}, el("tr", {}, ["同工", "自評", "評主管", "評同工", "合計"].map(h => el("th", {text:h})))),
      el("tbody", {}, rows.sort((a, b) => (a.d === a.n) - (b.d === b.n)).map(r => r.tr)))));
}


/* ---------- 雷達圖（網頁與 Word 共用，用 canvas 畫） ---------- */
const axisName = t => t.replace(/^[一二三四五六七八九十]、/, "").replace(/\s+[A-Za-z].*$/, "");
function radarData(pid){
  const g = received(pid), sm = summaryRows(pid), out = [];
  const sd = [];
  if (g.self.length) sd.push({label: g.self.length > 1 ? "自評（平均）" : "自評", values: sm.selfDown.map(r => r[3])});
  if (g.down.length) sd.push({label: "主管評", values: sm.selfDown.map(r => r[2])});
  if (sd.length) out.push({title: "自評 vs 主管評", axes: sm.selfDown.map(r => axisName(r[0])), series: sd});
  if (g.up.length) out.push({title: "同工評這位主管", axes: sm.up.map(r => axisName(r[0])), series: [{label: `同工評（${g.up.length} 份平均）`, values: sm.up.map(r => r[1])}]});
  return out;
}
function drawRadar(chart, theme){
  const W0 = 420, H0 = 380, dpr = 2;
  const cv = document.createElement("canvas"); cv.width = W0 * dpr; cv.height = H0 * dpr;
  cv.style.width = "100%"; cv.style.maxWidth = W0 + "px"; cv.setAttribute("role", "img");
  cv.setAttribute("aria-label", chart.title + "：" + chart.series.map(s => s.label + " " + s.values.map((v, i) => chart.axes[i] + (v == null ? "無" : v.toFixed(1))).join("、")).join("；"));
  const c = cv.getContext("2d"); c.scale(dpr, dpr);
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const T = theme === "print" ? {bg:"#ffffff", fg:"#1d2330", muted:"#6a7180", line:"#d9d6cf", colors:["#2f5d8c", "#c46a1a"]}
    : {bg:css("--surface"), fg:css("--fg"), muted:css("--muted"), line:css("--line"), colors:[css("--accent"), "#d98a3a"]};
  c.fillStyle = T.bg; c.fillRect(0, 0, W0, H0);
  const cx = W0 / 2, cy = 190, R = 120, n = chart.axes.length, ang = i => -Math.PI / 2 + i * 2 * Math.PI / n;
  const pt = (i, v) => [cx + Math.cos(ang(i)) * R * v / 5, cy + Math.sin(ang(i)) * R * v / 5];
  c.font = "600 15px 'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif"; c.fillStyle = T.fg; c.textAlign = "center";
  c.fillText(chart.title, cx, 22);
  c.lineWidth = 1; c.strokeStyle = T.line;
  for (let lv = 1; lv <= 5; lv++){ c.beginPath(); for (let i = 0; i <= n; i++){ const [x, y] = pt(i % n, lv); i ? c.lineTo(x, y) : c.moveTo(x, y) } c.stroke() }
  for (let i = 0; i < n; i++){ const [x, y] = pt(i, 5); c.beginPath(); c.moveTo(cx, cy); c.lineTo(x, y); c.stroke() }
  c.font = "11px sans-serif"; c.fillStyle = T.muted; c.textAlign = "left";
  for (let lv = 1; lv <= 5; lv++){ const [x, y] = pt(0, lv); c.fillText(String(lv), x + 4, y + 4) }
  c.font = "13px 'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif"; c.fillStyle = T.fg;
  chart.axes.forEach((a, i) => { const [x, y] = pt(i, 5.9); c.textAlign = Math.abs(x - cx) < 8 ? "center" : x > cx ? "left" : "right"; c.fillText(a, x, y + 5) });
  chart.series.forEach((s, si) => {
    const col = T.colors[si % T.colors.length];
    c.beginPath(); s.values.forEach((v, i) => { const [x, y] = pt(i, v || 0); i ? c.lineTo(x, y) : c.moveTo(x, y) }); c.closePath();
    c.globalAlpha = .18; c.fillStyle = col; c.fill(); c.globalAlpha = 1; c.strokeStyle = col; c.lineWidth = 2.5; c.stroke();
    s.values.forEach((v, i) => { if (v == null) return; const [x, y] = pt(i, v); c.beginPath(); c.arc(x, y, 3.5, 0, 7); c.fillStyle = col; c.fill() });
  });
  // 圖例
  c.font = "13px 'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif"; c.textAlign = "left";
  let lx = cx - chart.series.reduce((w, s) => w + c.measureText(s.label).width + 34, 0) / 2;
  chart.series.forEach((s, si) => { c.fillStyle = T.colors[si % T.colors.length]; c.fillRect(lx, H0 - 22, 14, 14); c.fillStyle = T.fg; c.fillText(s.label, lx + 20, H0 - 10); lx += c.measureText(s.label).width + 34 });
  return cv;
}
function radarPng(chart){
  const b64 = drawRadar(chart, "print").toDataURL("image/png").split(",")[1];
  const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u;
}

/* ---------- 個人報告 ---------- */
function sectionScores(kind, answers){
  return FORMS[kind].sections.map((s, si) => s.items.length ? avg(s.items.map((_, i) => answers[`r${si+1}_${i+1}`])) : null);
}
function received(pid){
  return {
    self: D.resp.filter(r => r.kind === "self" && r.rater_id === pid && r.locked).sort((a, b) => (a.slot || 1) - (b.slot || 1)),
    down: D.resp.filter(r => r.kind === "down" && r.ratee_id === pid && r.locked),
    up: D.resp.filter(r => r.kind === "up" && r.ratee_id === pid && r.locked)};
}
function summaryRows(pid){
  const g = received(pid), out = {selfDown:[], up:[], selfLabels: g.self.map(selfLabel)};
  FORMS.self.sections.forEach((s, si) => { if (!s.items.length) return;
    const svs = g.self.map(r => sectionScores("self", r.answers)[si]);
    const dv = avg(g.down.map(r => sectionScores("down", r.answers)[si]));
    out.selfDown.push([s.title, svs, dv, avg(svs)]); });
  FORMS.up.sections.forEach((s, si) => { if (!s.items.length) return;
    out.up.push([s.title, avg(g.up.map(r => sectionScores("up", r.answers)[si]))]); });
  return out;
}
function raterLabel(r, i){ return r.kind === "self" ? nameOf(r.rater_id) : anon ? `${r.kind === "up" ? "同工" : "主管"} ${String.fromCharCode(65 + i)}` : nameOf(r.rater_id) }
function respView(r, label){
  const f = FORMS[r.kind];
  const box = el("div", {class:"card"}, el("div", {class:"row"},
    el("h3", {style:"flex:1;margin:0", text: r.kind === "self" ? `${label}｜${nameOf(r.rater_id)}` : `${KIND[r.kind]}｜填寫人：${label}　評估對象：${nameOf(r.ratee_id)}`}),
    el("span", {class:"small muted", text:"送出 " + fmt(r.submitted_at)}),
    el("button", {class:"btn", type:"button", onclick:()=>downloadDoc(docForResponse(r, label), `${nameOf(r.ratee_id)}_${r.kind === "self" ? label : KIND[r.kind] + "_" + label}.docx`)}, "匯出 Word"),
    el("button", {class:"btn", type:"button", onclick: async ()=>{
      if (!confirm(`解鎖後，${nameOf(r.rater_id)} 可以重新填寫並送出這份表（舊內容會被新內容取代）。確定？`)) return;
      const {error} = await sb.from("sr_responses").update({locked:false}).eq("id", r.id);
      if (error) return toast("解鎖失敗：" + error.message); r.locked = false; render(); toast("已解鎖，請通知他重新填寫"); }}, "解鎖重填"),
    el("button", {class:"btn", type:"button", onclick: async ()=>{
      if (!confirm(`永久刪除 ${nameOf(r.rater_id)} 的這份「${KIND[r.kind]}」？刪除後無法復原，他需要重新填寫。`)) return;
      const {error} = await sb.from("sr_responses").delete().eq("id", r.id);
      if (error) return toast("刪除失敗：" + error.message); D.resp = D.resp.filter(x => x !== r); render(); toast("已刪除"); }}, "刪除")));
  Object.entries(r.meta || {}).forEach(([k, v]) => { const m = f.meta.find(x => x.k === k); if (m && v) box.append(el("p", {class:"small", text:`${metaLabel(m)}：${v}`})) });
  f.sections.forEach((s, si) => {
    box.append(el("h4", {text:s.title}));
    s.items.forEach((t, i) => box.append(el("div", {class:"small"}, el("span", {class:"score", text:String(r.answers[`r${si+1}_${i+1}`] ?? "—")}), ` ${i+1}. ${t}`)));
    (s.open || []).forEach((t, i) => { box.append(el("p", {class:"small muted", style:"margin:8px 0 0", text:t.split("\n")[0]}), el("div", {class:"ans", text:r.answers[`o${si+1}_${i+1}`] || "（未填）"})) });
  });
  return box;
}
function viewPerson(){
  const act = D.people.filter(p => p.active);
  if (!sel) sel = act[0]?.id;
  const pick = el("select", {class:"big", onchange:ev=>{ sel = +ev.target.value; render() }}, act.map(p => el("option", {value:String(p.id), selected: p.id === sel ? true : null, text:p.name})));
  const g = received(sel), sm = summaryRows(sel), wr = written(sel);
  const anonBox = el("label", {class:"row small"}, el("input", {type:"checkbox", checked: anon ? true : null, onchange:ev=>{ anon = ev.target.checked; render() }}), "匿名顯示（隱藏填寫人姓名）");
  const out = el("div", {},
    el("div", {class:"card"}, el("div", {class:"row"}, el("div", {style:"flex:1;min-width:200px"}, pick), anonBox,
      el("button", {class:"btn primary", type:"button", onclick:()=>downloadDoc(docForPerson(sel), `${nameOf(sel)}_${CFG.cycle}年度評比_被評報告.docx`)}, "匯出：他被評的報告"),
      el("button", {class:"btn", type:"button", onclick:()=>downloadDoc(docForWriter(sel), `${nameOf(sel)}_${CFG.cycle}年度評比_他填寫的表.docx`)}, "匯出：他填寫的所有表")),
      el("div", {class:"row", style:"margin-top:8px"}, el("span", {class:"small muted", text:"PDF（排版固定、含雷達圖）："}),
        el("button", {class:"btn", type:"button", onclick:()=>openPDF(`${nameOf(sel)}_被評報告`, [personHTML(sel)])}, "PDF：他被評的報告"),
        el("button", {class:"btn", type:"button", onclick:()=>openPDF(`${nameOf(sel)}_填寫的表`, [writerHTML(sel)])}, "PDF：他填寫的所有表")),
      el("p", {class:"small muted", text:`他被評：自評 ${g.self.length} 份、主管評他 ${g.down.length} 份、同工評他（主管）${g.up.length} 份。他填寫：評主管 ${wr.up.length} 份、評同工 ${wr.down.length} 份。`})),
    el("div", {class:"card tw"}, el("h3", {text:"分數總覽（各面向平均）"}),
      el("table", {}, el("thead", {}, el("tr", {}, ["面向", ...(sm.selfLabels.length ? sm.selfLabels : ["自評"]), "主管評", "差距"].map(h => el("th", {text:h})))),
        el("tbody", {}, sm.selfDown.map(([t, svs, b, a]) => el("tr", {}, el("td", {text:t}), (svs.length ? svs : [null]).map(v => el("td", {text:f1(v)})), el("td", {text:f1(b)}),
          el("td", {class: a != null && b != null && Math.abs(a - b) >= 1 ? "err" : "", text: a != null && b != null ? (a - b > 0 ? "+" : "") + (a - b).toFixed(1) : "—"}))))),
      el("p", {class:"small muted", text:"差距 = 自評（多份時取平均）− 主管評；相差 1 分以上標紅，可作為面談重點。"}),
      g.up.length ? el("div", {}, el("h3", {style:"margin-top:16px", text:"同工評這位主管"}), el("table", {}, el("tbody", {}, sm.up.map(([t, a]) => el("tr", {}, el("td", {text:t}), el("td", {text:f1(a)})))))) : null));
  const charts = radarData(sel);
  if (charts.length) out.append(el("div", {class:"card"}, el("h3", {text:"雷達圖"}), el("div", {class:"radars"}, charts.map(ch => drawRadar(ch, "screen")))));
  out.append(el("h3", {style:"margin-top:24px", text:`一、${nameOf(sel)} 被評的內容`}));
  g.self.forEach(r => out.append(respView(r, selfLabel(r))));
  g.down.forEach((r, i) => out.append(respView(r, raterLabel(r, i))));
  g.up.forEach((r, i) => out.append(respView(r, raterLabel(r, i))));
  if (!g.self.length && !g.down.length && !g.up.length) out.append(el("p", {class:"muted", text:"還沒有資料。"}));
  out.append(el("h3", {style:"margin-top:24px", text:`二、${nameOf(sel)} 填寫的評比（評主管、評同工）`}));
  wr.up.forEach(r => out.append(respView(r, nameOf(r.rater_id))));
  wr.down.forEach(r => out.append(respView(r, nameOf(r.rater_id))));
  if (!wr.up.length && !wr.down.length) out.append(el("p", {class:"muted", text:"還沒有資料。"}));
  return out;
}
function written(pid){
  const by = k => D.resp.filter(r => r.kind === k && r.rater_id === pid && r.locked);
  return {up: by("up"), down: by("down")};
}

/* ---------- Word ---------- */
const W = window.docx;
const P = (text, o = {}) => new W.Paragraph({spacing:{after:80}, ...o, children:[new W.TextRun({text, ...(o.run || {})})]});
const H = (text, level) => new W.Paragraph({text, heading: level, spacing:{before:200, after:100}});
function respParagraphs(r, label){
  const f = FORMS[r.kind], ps = [];
  ps.push(H(r.kind === "self" ? f.title + (r.meta?.dept ? `（${r.meta.dept}）` : "") : f.title + (label ? `（填寫人：${label}）` : ""), W.HeadingLevel.HEADING_2));
  if (r.kind === "self") ps.push(P(`姓名：${nameOf(r.rater_id)}`));
  if (r.kind === "down") ps.push(P(`主管姓名：${label}　評估對象：${nameOf(r.ratee_id)}`));
  if (r.kind === "up") ps.push(P(`評估的主管：${nameOf(r.ratee_id)}`));
  f.meta.forEach(m => ps.push(P(`${metaLabel(m)}：${r.meta?.[m.k] || ""}`)));
  ps.push(P(`送出時間：${fmt(r.submitted_at)}　評分：1 幾乎沒有做到／2 較少做到／3 基本做到／4 大多能做到／5 持續且明確做到${f.na ? "／N/A 不適用" : ""}`, {run:{size:18, color:"666666"}}));
  f.sections.forEach((s, si) => {
    ps.push(H(s.title, W.HeadingLevel.HEADING_3));
    s.items.forEach((t, i) => ps.push(new W.Paragraph({spacing:{after:60}, children:[new W.TextRun({text:`【${r.answers[`r${si+1}_${i+1}`] ?? "未填"}】`, bold:true}), new W.TextRun({text:`　${i+1}. ${t}`})]})));
    (s.open || []).forEach((t, i) => {
      ps.push(P((s.items.length ? (s.open.length > 1 ? `開放題 ${i+1}：` : "開放題：") : `${i+1}. `) + t.split("\n")[0], {run:{bold:true}}));
      String(r.answers[`o${si+1}_${i+1}`] || "（未填）").split("\n").forEach(line => ps.push(P(line, {indent:{left:360}})));
    });
  });
  return ps;
}
function cellT(t, bold){ return new W.TableCell({children:[new W.Paragraph({children:[new W.TextRun({text:t, bold})]})]}) }
function tableOf(head, rows){ return new W.Table({width:{size:100, type:W.WidthType.PERCENTAGE}, rows:[new W.TableRow({children:head.map(h => cellT(h, true))}), ...rows.map(r => new W.TableRow({children:r.map(c => cellT(c))}))]}) }
function docForResponse(r, label){ return new W.Document({styles:{default:{document:{run:{font:"Microsoft JhengHei", size:22}}}}, sections:[{children: respParagraphs(r, label)}]}) }
function docForWriter(pid){
  const g = received(pid), wr = written(pid), ch = [];
  ch.push(new W.Paragraph({text:`${nameOf(pid)} 填寫的評比表　${D.cycle.title}`, heading:W.HeadingLevel.TITLE}));
  if (g.self.length){ ch.push(H("一、自評", W.HeadingLevel.HEADING_1)); g.self.forEach(r => ch.push(...respParagraphs(r, ""))) }
  if (wr.up.length){ ch.push(H("二、評主管（同工向上評比）", W.HeadingLevel.HEADING_1)); wr.up.forEach(r => ch.push(...respParagraphs(r, nameOf(r.rater_id)))) }
  if (wr.down.length){ ch.push(H("三、評同工（主管向下評比）", W.HeadingLevel.HEADING_1)); wr.down.forEach(r => ch.push(...respParagraphs(r, nameOf(r.rater_id)))) }
  if (ch.length === 1) ch.push(P("還沒有送出任何表。"));
  return new W.Document({styles:{default:{document:{run:{font:"Microsoft JhengHei", size:22}}}}, sections:[{children: ch}]});
}
function docForPerson(pid){
  const g = received(pid), sm = summaryRows(pid), ch = [];
  ch.push(new W.Paragraph({text:`${nameOf(pid)}　${D.cycle.title}`, heading:W.HeadingLevel.TITLE}));
  ch.push(H("分數總覽（各面向平均）", W.HeadingLevel.HEADING_1));
  ch.push(tableOf(["面向", ...(sm.selfLabels.length ? sm.selfLabels : ["自評"]), "主管評", "差距"], sm.selfDown.map(([t, svs, b, a]) => [t, ...(svs.length ? svs : [null]).map(f1), f1(b), a != null && b != null ? (a - b).toFixed(1) : "—"])));
  if (g.up.length){ ch.push(H("同工評這位主管（平均）", W.HeadingLevel.HEADING_2)); ch.push(tableOf(["面向", "平均"], sm.up.map(([t, a]) => [t, f1(a)]))) }
  radarData(pid).forEach(c => ch.push(new W.Paragraph({alignment: W.AlignmentType.CENTER, spacing:{before:200, after:200}, children:[new W.ImageRun({data: radarPng(c), transformation:{width: 336, height: 304}})]})));
  if (g.self.length){ ch.push(H("一、自評", W.HeadingLevel.HEADING_1)); g.self.forEach(r => ch.push(...respParagraphs(r, g.self.length > 1 ? selfLabel(r) : ""))) }
  if (g.down.length){ ch.push(H("二、主管評同工", W.HeadingLevel.HEADING_1)); g.down.forEach((r, i) => ch.push(...respParagraphs(r, raterLabel(r, i)))) }
  if (g.up.length){ ch.push(H("三、同工評主管", W.HeadingLevel.HEADING_1)); g.up.forEach((r, i) => ch.push(...respParagraphs(r, raterLabel(r, i)))) }
  return new W.Document({styles:{default:{document:{run:{font:"Microsoft JhengHei", size:22}}}}, sections:[{children: ch}]});
}
async function downloadDoc(doc, name){ saveBlob(await W.Packer.toBlob(doc), name) }
function saveBlob(blob, name){ const a = el("a", {href:URL.createObjectURL(blob), download:name.replace(/[\\/:*?"<>|]/g, "_")}); document.body.append(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove() }, 1000) }


/* ---------- PDF（用瀏覽器的列印 → 儲存為 PDF，中文與排版最穩定） ---------- */
const esc = t => String(t ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
function respHTML(r, label){
  const f = FORMS[r.kind]; let h = "";
  h += `<h2>${esc(r.kind === "self" ? f.title + (r.meta?.dept ? `（${r.meta.dept}）` : "") : f.title + (label ? `（填寫人：${label}）` : ""))}</h2>`;
  const info = [];
  if (r.kind === "self") info.push(`姓名：${nameOf(r.rater_id)}`);
  if (r.kind === "down") info.push(`主管姓名：${label}`, `評估對象：${nameOf(r.ratee_id)}`);
  if (r.kind === "up") info.push(`評估的主管：${nameOf(r.ratee_id)}`);
  f.meta.forEach(m => info.push(`${metaLabel(m)}：${r.meta?.[m.k] || ""}`));
  info.push(`送出時間：${fmt(r.submitted_at)}`);
  h += `<p class="info">${info.map(esc).join("　｜　")}</p>`;
  h += `<p class="legend">評分：1 幾乎沒有做到／2 較少做到／3 基本做到／4 大多能做到／5 持續且明確做到${f.na ? "／N/A 不適用" : ""}</p>`;
  f.sections.forEach((s, si) => {
    h += `<h3>${esc(s.title)}</h3>`;
    s.items.forEach((t, i) => { h += `<div class="it"><span class="sc">${esc(r.answers[`r${si+1}_${i+1}`] ?? "—")}</span><span>${i+1}. ${esc(t)}</span></div>` });
    (s.open || []).forEach((t, i) => { h += `<div class="oq"><div class="ot">${esc((s.items.length ? (s.open.length > 1 ? `開放題 ${i+1}：` : "開放題：") : `${i+1}. `) + t.split("\n")[0])}</div><div class="oa">${esc(r.answers[`o${si+1}_${i+1}`] || "（未填）")}</div></div>` });
  });
  return `<section class="resp">${h}</section>`;
}
function personHTML(pid){
  const g = received(pid), sm = summaryRows(pid); let h = `<h1>${esc(nameOf(pid))}　${esc(D.cycle.title)}</h1><p class="sub">被評報告${anon ? "（匿名）" : ""}</p>`;
  const heads = ["面向", ...(sm.selfLabels.length ? sm.selfLabels : ["自評"]), "主管評", "差距"];
  h += `<h2>分數總覽（各面向平均）</h2><table><tr>${heads.map(x => `<th>${esc(x)}</th>`).join("")}</tr>` +
    sm.selfDown.map(([t, svs, b, a]) => `<tr><td>${esc(t)}</td>${(svs.length ? svs : [null]).map(v => `<td>${f1(v)}</td>`).join("")}<td>${f1(b)}</td><td${a != null && b != null && Math.abs(a - b) >= 1 ? ' class="hi"' : ""}>${a != null && b != null ? (a - b > 0 ? "+" : "") + (a - b).toFixed(1) : "—"}</td></tr>`).join("") + `</table>`;
  if (g.up.length) h += `<h2>同工評這位主管（平均）</h2><table><tr><th>面向</th><th>平均</th></tr>${sm.up.map(([t, a]) => `<tr><td>${esc(t)}</td><td>${f1(a)}</td></tr>`).join("")}</table>`;
  const charts = radarData(pid);
  if (charts.length) h += `<div class="radars">${charts.map(c => `<img alt="${esc(c.title)}" src="${drawRadar(c, "print").toDataURL("image/png")}">`).join("")}</div>`;
  if (g.self.length) h += `<h1 class="part">一、自評</h1>` + g.self.map(r => respHTML(r, "")).join("");
  if (g.down.length) h += `<h1 class="part">二、主管評同工</h1>` + g.down.map((r, i) => respHTML(r, raterLabel(r, i))).join("");
  if (g.up.length) h += `<h1 class="part">三、同工評主管</h1>` + g.up.map((r, i) => respHTML(r, raterLabel(r, i))).join("");
  return `<article>${h}</article>`;
}
function writerHTML(pid){
  const g = received(pid), wr = written(pid); let h = `<h1>${esc(nameOf(pid))}　${esc(D.cycle.title)}</h1><p class="sub">他填寫的評比表</p>`;
  if (g.self.length) h += `<h1 class="part">一、自評</h1>` + g.self.map(r => respHTML(r, "")).join("");
  if (wr.up.length) h += `<h1 class="part">二、評主管（同工向上評比）</h1>` + wr.up.map(r => respHTML(r, nameOf(r.rater_id))).join("");
  if (wr.down.length) h += `<h1 class="part">三、評同工（主管向下評比）</h1>` + wr.down.map(r => respHTML(r, nameOf(r.rater_id))).join("");
  if (!g.self.length && !wr.up.length && !wr.down.length) h += `<p>還沒有送出任何表。</p>`;
  return `<article>${h}</article>`;
}
function openPDF(title, articles){
  const w = window.open("", "_blank");
  if (!w) { toast("瀏覽器擋住了新視窗，請允許彈出視窗後再按一次"); return }
  w.document.write(pdfDocHTML(title, articles));
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print() } catch(e){} }, 600);
}
function pdfDocHTML(title, articles){
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
    @page{size:A4;margin:14mm 14mm 16mm}
    body{font-family:"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;color:#1d2330;font-size:10.5pt;line-height:1.55;margin:0;background:#fff}
    .bar{position:sticky;top:0;background:#2f5d8c;color:#fff;padding:10px 16px;font-size:14px;display:flex;gap:12px;align-items:center}
    .bar button{font:inherit;padding:6px 14px;border-radius:8px;border:0;background:#fff;color:#2f5d8c;font-weight:600;cursor:pointer}
    .doc{max-width:180mm;margin:0 auto;padding:12px}
    article+article{break-before:page}
    h1{font-size:17pt;margin:0 0 2px} h1.part{font-size:14pt;margin:18px 0 6px;border-bottom:2px solid #2f5d8c;padding-bottom:4px;break-after:avoid}
    .sub{color:#6a7180;margin:0 0 10px}
    h2{font-size:12.5pt;margin:14px 0 6px;break-after:avoid} h3{font-size:11pt;margin:12px 0 4px;color:#2f5d8c;break-after:avoid}
    table{border-collapse:collapse;width:100%;margin:4px 0 8px} th,td{border:1px solid #d9d6cf;padding:4px 8px;text-align:left} th{background:#f1efea}
    td.hi{color:#b3261e;font-weight:700}
    .radars{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:8px 0;break-inside:avoid} .radars img{width:84mm}
    .resp{margin-top:6px} .info{margin:2px 0;color:#333} .legend{color:#6a7180;font-size:9pt;margin:2px 0 6px}
    .it{display:flex;gap:8px;padding:3px 0;border-bottom:1px dotted #e3e1dc;break-inside:avoid} .sc{min-width:2.4em;text-align:center;font-weight:700;color:#2f5d8c;border:1px solid #2f5d8c;border-radius:4px;height:1.5em;line-height:1.5em}
    .oq{margin:6px 0 8px;break-inside:avoid} .ot{font-weight:600} .oa{white-space:pre-wrap;background:#f6f5f2;border-radius:6px;padding:6px 10px;margin-top:3px}
    @media print{.bar{display:none}.doc{padding:0;max-width:none}}
  </style></head><body><div class="bar"><span style="flex:1">在列印視窗的「目的地／印表機」選「儲存為 PDF」</span><button onclick="print()">列印／存成 PDF</button></div><div class="doc">${articles.join("")}</div></body></html>`;
}

/* ---------- 匯出 ---------- */
function viewExport(){
  const anonBox = el("label", {class:"row"}, el("input", {type:"checkbox", checked: anon ? true : null, onchange:ev=>{ anon = ev.target.checked }}), "匿名匯出（主管評、同工評的填寫人改成「主管 A」「同工 A」）");
  return el("div", {},
    el("div", {class:"card"}, el("h3", {text:"全部同工的 Word（壓縮檔）"}),
      el("p", {class:"small muted", text:"「被評報告」：每位同工一個檔，含分數總覽＋自評＋主管評他＋（主管才有）同工評他。"}), anonBox,
      el("button", {class:"btn primary", type:"button", onclick: async ev=>{
        const b = ev.currentTarget; b.disabled = true; b.textContent = "產生中…";
        const zip = new JSZip();
        for (const p of D.people.filter(x => x.active)){ const g = received(p.id); if (!g.self.length && !g.down.length && !g.up.length) continue;
          zip.file(`${p.name}_${CFG.cycle}年度評比_被評報告.docx`, await W.Packer.toBlob(docForPerson(p.id))) }
        saveBlob(await zip.generateAsync({type:"blob"}), `${CFG.cycle}年度評比_全部被評報告${anon ? "_匿名" : ""}.zip`);
        b.disabled = false; b.textContent = "下載全部被評報告";
      }}, "下載全部被評報告"),
      el("p", {class:"small muted", style:"margin-top:14px", text:"「填寫的表」：每位同工一個檔，含他寫的自評、評主管、評同工（就像原本每人交回來的 Word 表）。"}),
      el("button", {class:"btn", type:"button", onclick: async ev=>{
        const b = ev.currentTarget; b.disabled = true; b.textContent = "產生中…";
        const zip = new JSZip();
        for (const p of D.people.filter(x => x.active)){ const g = received(p.id), wr = written(p.id); if (!g.self.length && !wr.up.length && !wr.down.length) continue;
          zip.file(`${p.name}_${CFG.cycle}年度評比_填寫的表.docx`, await W.Packer.toBlob(docForWriter(p.id))) }
        saveBlob(await zip.generateAsync({type:"blob"}), `${CFG.cycle}年度評比_全部填寫的表.zip`);
        b.disabled = false; b.textContent = "下載全部填寫的表";
      }}, "下載全部填寫的表")),
    el("div", {class:"card"}, el("h3", {text:"全部同工的 PDF（一個檔，每人從新的一頁開始）"}),
      el("p", {class:"small muted", text:"會開一個新視窗並跳出列印，請選「儲存為 PDF」。匿名設定照上面的勾選。"}),
      el("div", {class:"row"},
        el("button", {class:"btn primary", type:"button", onclick:()=>{ const ps = D.people.filter(p => { const g = received(p.id); return p.active && (g.self.length || g.down.length || g.up.length) });
          if (!ps.length) return toast("還沒有資料"); openPDF(`${CFG.cycle}年度評比_全部被評報告`, ps.map(p => personHTML(p.id))) }}, "PDF：全部被評報告"),
        el("button", {class:"btn", type:"button", onclick:()=>{ const ps = D.people.filter(p => { const g = received(p.id), w = written(p.id); return p.active && (g.self.length || w.up.length || w.down.length) });
          if (!ps.length) return toast("還沒有資料"); openPDF(`${CFG.cycle}年度評比_全部填寫的表`, ps.map(p => writerHTML(p.id))) }}, "PDF：全部填寫的表"))),
    el("div", {class:"card"}, el("h3", {text:"分數明細（Excel 可開的 CSV）"}),
      el("p", {class:"small muted", text:"每一份表一列，包含每題分數，方便用 Excel 做統計。"}),
      el("button", {class:"btn", type:"button", onclick: exportCSV}, "下載 CSV")));
}
function exportCSV(){
  const rows = [["類型", "填寫人", "評估對象", "送出時間", "題號", "題目", "分數或內容"]];
  const cnt = {};
  D.resp.filter(r => r.locked).forEach(r => {
    const f = FORMS[r.kind]; const k = r.kind + r.ratee_id; cnt[k] = (cnt[k] || 0);
    const who = r.kind === "self" ? nameOf(r.rater_id) + (r.meta?.dept ? `（${r.meta.dept}）` : "") : anon ? `${r.kind === "up" ? "同工" : "主管"} ${String.fromCharCode(65 + cnt[k]++)}` : nameOf(r.rater_id);
    f.sections.forEach((s, si) => {
      s.items.forEach((t, i) => rows.push([KIND[r.kind], who, nameOf(r.ratee_id), fmt(r.submitted_at), `${si+1}-${i+1}`, t, r.answers[`r${si+1}_${i+1}`] ?? ""]));
      (s.open || []).forEach((t, i) => rows.push([KIND[r.kind], who, nameOf(r.ratee_id), fmt(r.submitted_at), `${si+1}-開${i+1}`, t.split("\n")[0], r.answers[`o${si+1}_${i+1}`] || ""]));
    });
  });
  const csv = "﻿" + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  saveBlob(new Blob([csv], {type:"text/csv"}), `${CFG.cycle}年度評比_分數明細${anon ? "_匿名" : ""}.csv`);
}

/* ---------- 名單設定 ---------- */
function viewRoster(){
  const c = D.cycle;
  const dl = el("input", {type:"datetime-local", value: c ? new Date(new Date(c.deadline).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""});
  const open = el("input", {type:"checkbox", checked: c?.open ? true : null});
  const newName = el("input", {type:"text", placeholder:"新同工姓名"});
  const people = D.people;
  const pairBox = (p, kind, label) => {
    const list = D.pairs.filter(x => x.kind === kind && x.rater_id === p.id);
    const add = el("select", {}, el("option", {value:"", text:"＋ 加入…"}), people.filter(x => x.active && x.id !== p.id && !list.some(l => l.ratee_id === x.id)).map(x => el("option", {value:String(x.id), text:x.name})));
    add.onchange = async ()=>{ if (!add.value) return;
      const {error} = await sb.from("sr_pairs").insert({cycle:CFG.cycle, kind, rater_id:p.id, ratee_id:+add.value});
      if (error) return toast("新增失敗：" + error.message); await loadAll(); render(); };
    return el("div", {class:"small"}, el("b", {text:label + "："}), list.map(x => el("span", {style:"margin-right:6px"}, nameOf(x.ratee_id),
      el("button", {class:"btn link", type:"button", "aria-label":"移除", onclick: async ()=>{ if (!confirm(`移除「${p.name} ${label} ${nameOf(x.ratee_id)}」？`)) return;
        const {error} = await sb.from("sr_pairs").delete().match({cycle:CFG.cycle, kind, rater_id:p.id, ratee_id:x.ratee_id}); if (error) return toast(error.message); await loadAll(); render(); }}, "×"))), add);
  };
  return el("div", {},
    el("div", {class:"card"}, el("h3", {text:"評比設定"}),
      el("div", {class:"row"}, el("label", {}, "截止時間 ", dl), el("label", {class:"row"}, open, "開放填寫"),
        el("button", {class:"btn primary", type:"button", onclick: async ()=>{
          const {error} = await sb.from("sr_cycles").update({deadline: new Date(dl.value).toISOString(), open: open.checked}).eq("id", CFG.cycle);
          if (error) return toast("儲存失敗：" + error.message); await loadAll(); render(); toast("已儲存"); }}, "儲存"))),
    el("div", {class:"card"}, el("h3", {text:"新增同工"}), el("div", {class:"row"}, el("div", {style:"flex:1"}, newName),
      el("button", {class:"btn", type:"button", onclick: async ()=>{ const n = newName.value.trim(); if (!n) return;
        const {error} = await sb.from("sr_people").insert({name:n, sort: Math.max(0, ...people.map(p => p.sort)) + 1}); if (error) return toast("新增失敗：" + error.message); await loadAll(); render(); }}, "新增"))),
    el("div", {class:"card tw"}, el("h3", {text:"同工與評比對象"}),
      el("p", {class:"small muted", text:"「評主管」是他要評的主管；「評同工」是他（身為主管）要評的同工。停用的同工不會出現在名單裡。"}),
      el("table", {}, el("thead", {}, el("tr", {}, ["姓名", "要寫自評", "啟用", "評比對象"].map(h => el("th", {text:h})))),
        el("tbody", {}, people.map(p => el("tr", {},
          el("td", {text:p.name}),
          el("td", {}, el("input", {type:"checkbox", checked: p.self_required ? true : null, onchange: async ev=>{ await sb.from("sr_people").update({self_required: ev.target.checked}).eq("id", p.id); await loadAll() }})),
          el("td", {}, el("input", {type:"checkbox", checked: p.active ? true : null, onchange: async ev=>{ await sb.from("sr_people").update({active: ev.target.checked}).eq("id", p.id); await loadAll(); render() }})),
          el("td", {}, pairBox(p, "up", "評主管"), pairBox(p, "down", "評同工"))))))));
}

/* ---------- 管理者 ---------- */
function viewAdmins(){
  const email = el("input", {type:"email", placeholder:"新管理者 Email"});
  const pw = el("input", {type:"password", autocomplete:"new-password", minlength:"6", placeholder:"新密碼（至少 6 碼）"});
  return el("div", {},
    el("div", {class:"card"}, el("h3", {text:"管理者白名單"}),
      el("p", {class:"small muted", text:"名單裡的 Email 登入後可以看到所有評比內容。交接時先加新的人，確認他能登入後再移除舊的。新管理者第一次使用，請在登入頁按「第一次使用：設定密碼」，自己設定密碼並點確認信。"}),
      el("table", {}, el("tbody", {}, D.admins.map(a => el("tr", {}, el("td", {text:a.email}), el("td", {class:"muted small", text:a.note || ""}),
        el("td", {}, el("button", {class:"btn link", type:"button", onclick: async ()=>{
          if (D.admins.length <= 1) return toast("至少要保留一位管理者");
          if (!confirm(`移除管理者 ${a.email}？`)) return;
          const {error} = await sb.from("sr_admins").delete().eq("email", a.email); if (error) return toast(error.message); await loadAll(); render(); }}, "移除")))))),
      el("div", {class:"row", style:"margin-top:10px"}, el("div", {style:"flex:1"}, email), el("button", {class:"btn", type:"button", onclick: async ()=>{
        const e = email.value.trim().toLowerCase(); if (!e.includes("@")) return toast("請輸入 Email");
        const {error} = await sb.from("sr_admins").insert({email:e}); if (error) return toast("新增失敗：" + error.message); await loadAll(); render(); toast("已加入"); }}, "加入"))),
    el("div", {class:"card"}, el("h3", {text:"設定我的密碼"}), el("div", {class:"row"}, el("div", {style:"flex:1"}, pw),
      el("button", {class:"btn", type:"button", onclick: ev => withBusy(ev.currentTarget, "儲存中…", async ()=>{ if (!pwOk(pw.value)) return toast("密碼至少 6 碼"); const {error} = await sb.auth.updateUser({password: pw.value}); toast(error ? "設定失敗：" + error.message : "密碼已設定"); pw.value = "" })}, "儲存密碼"))));
}

let recovering = /type=recovery/.test(location.hash);
sb.auth.onAuthStateChange(ev => {
  if (ev === "PASSWORD_RECOVERY"){ recovering = true; setTimeout(viewNewPassword, 0); return }
  if (ev === "SIGNED_IN" && !D.cycle && !recovering) setTimeout(start, 0);
});
if (recovering) viewNewPassword(); else start();
