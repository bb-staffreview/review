/* 全職同工年度評比：填寫頁（不需登入；選「我是誰」）
   送出後內容只存在資料庫，這個頁面讀不到任何人的作答，只知道「誰已送出」。
   草稿只存在這台裝置的瀏覽器裡。 */
const CFG = window.SR_CONFIG;
const sb = supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {auth: {persistSession: false}});
const $ = s => document.querySelector(s);
const app = $("#app");
let S = null;               // 伺服器狀態：cycle, people, pairs, done
let me = null;              // 我的 id
let F = null;               // 目前在填的表 {kind, ratee, data:{meta,answers}}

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
const store = {
  get(k){ try { return localStorage.getItem(k) } catch(e){ return null } },
  set(k, v){ try { localStorage.setItem(k, v) } catch(e){} },
  del(k){ try { localStorage.removeItem(k) } catch(e){} }
};
const draftKey = (kind, ratee, slot = 1) => `sr:${CFG.cycle}:${kind}:${me}:${ratee}` + (slot > 1 ? `:s${slot}` : "");
const nameOf = id => S.people.find(p => p.id === id)?.name || "?";
const isDone = (kind, rater, ratee, slot) => S.done.some(d => d[0] === kind && d[1] === rater && d[2] === ratee && (slot == null || (d[3] || 1) === slot));
const MAX_SELF = 5;
const selfSlots = () => { const s = new Set([1]); S.done.forEach(d => { if (d[0] === "self" && d[1] === me) s.add(d[3] || 1) });
  for (let i = 2; i <= MAX_SELF; i++) if (store.get(draftKey("self", me, i))) s.add(i); return [...s].sort((a, b) => a - b) };
const fmtDeadline = () => { const d = new Date(S.cycle.deadline); return `${d.getMonth()+1}/${d.getDate()}（${"日一二三四五六"[d.getDay()]}）${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}` };
const closed = () => !S.cycle.open || new Date() > new Date(S.cycle.deadline);

async function load(){
  const {data, error} = await sb.rpc("sr_public_state", {p_cycle: CFG.cycle});
  if (error || !data?.cycle){ app.replaceChildren(el("div", {class:"card err", text:"資料讀取失敗，請稍後重新整理。"})); return false }
  S = data; return true;
}
function myTasks(){
  const t = [];
  const p = S.people.find(x => x.id === me);
  if (p?.self) t.push({kind:"self", ratee:me});
  S.pairs.filter(x => x[0] === "up" && x[1] === me).forEach(x => t.push({kind:"up", ratee:x[2]}));
  S.pairs.filter(x => x[0] === "down" && x[1] === me).forEach(x => t.push({kind:"down", ratee:x[2]}));
  return t;
}

/* ---------- 畫面一：我是誰 ---------- */
function viewWho(){
  $("#dock").hidden = true; $("#who").textContent = "";
  const sel = el("select", {class:"big", id:"who-sel", "aria-label":"選擇你的名字"},
    el("option", {value:"", text:"— 請選擇你的名字 —"}),
    S.people.map(p => el("option", {value:String(p.id), text:p.name})));
  app.replaceChildren(
    el("div", {class:"card"},
      el("h2", {text:S.cycle.title}),
      el("p", {class:"muted", text:`截止時間：${fmtDeadline()}。送出後內容只有執行牧師看得到。`}),
      closed() ? el("p", {class:"notice", text:"這次評比已經截止，無法再填寫。"}) : null,
      el("label", {for:"who-sel"}, el("h3", {text:"我是誰"})), sel,
      el("p", {class:"small muted", text:"選好後，下次用同一台手機或電腦打開會記得你。"}),
      el("button", {class:"btn primary", type:"button", style:"width:100%;margin-top:8px", onclick:()=>{
        if (!sel.value) { sel.focus(); return }
        me = +sel.value; store.set("sr:me", String(me)); go("#/tasks");
      }}, "下一步")));
}

/* ---------- 畫面二：我的待填表單 ---------- */
function viewTasks(){
  $("#dock").hidden = true;
  $("#who").replaceChildren(nameOf(me), " ", el("button", {class:"btn link", type:"button", onclick:()=>{ store.del("sr:me"); me = null; go("#/") }}, "切換"));
  const tasks = myTasks();
  const n = tasks.filter(t => isDone(t.kind, me, t.ratee)).length;
  const groups = [["self", "自評"], ["up", "評主管（同工向上評比）"], ["down", "評同工（主管向下評比）"]];
  const box = el("div");
  for (const [k, label] of groups){
    const ts = tasks.filter(t => t.kind === k); if (!ts.length) continue;
    box.append(el("h3", {style:"margin-top:18px", text:label}));
    const row = (t, slot) => {
      const done = isDone(t.kind, me, t.ratee, slot), draftRaw = !done && store.get(draftKey(t.kind, t.ratee, slot));
      let dmeta = {}; try { dmeta = JSON.parse(draftRaw || "{}").meta || {} } catch(e){}
      const title = t.kind === "self" ? (slot > 1 ? `同工自評表（第 ${slot} 份）` : "同工自評表") + (dmeta.dept ? `：${dmeta.dept}` : "")
        : t.kind === "up" ? `評主管：${nameOf(t.ratee)}` : `評同工：${nameOf(t.ratee)}`;
      return el("button", {class:"task" + (done ? " locked" : ""), type:"button", disabled: done || closed() ? true : null,
        onclick:()=> go(`#/form/${t.kind}/${t.ratee}` + (slot > 1 ? `/${slot}` : ""))},
        el("span", {class:"t"}, el("b", {text:title}), el("small", {text: done ? "已送出，內容只有執行牧師看得到" : draftRaw ? "有草稿，點進去繼續填" : t.kind === "self" ? "每個人都要寫" : FORMS[t.kind].title})),
        el("span", {class:"badge " + (done ? "done" : draftRaw ? "draft" : "todo"), text: done ? "✓ 已送出" : draftRaw ? "填寫中" : "未填"}));
    };
    ts.forEach(t => {
      if (t.kind !== "self") return box.append(row(t, 1));
      const slots = selfSlots(); slots.forEach(sl => box.append(row(t, sl)));
      const next = Math.max(...slots) + 1;
      if (next <= MAX_SELF && !closed()) box.append(el("p", {class:"small muted", style:"margin:4px 0 0"},
        "同時在部門和牧區服事？可以依不同身份各填一份。 ",
        el("button", {class:"btn link", type:"button", onclick:()=>go(`#/form/self/${me}/${next}`)}, "＋ 再填一份自評")));
    });
  }
  app.replaceChildren(
    el("div", {class:"card"},
      el("h2", {text:`${nameOf(me)}，你好`}),
      el("p", {class:"muted", text:`你有 ${tasks.length} 份表要填，已送出 ${n} 份。截止時間：${fmtDeadline()}`}),
      closed() ? el("p", {class:"notice", text:"這次評比已經截止，無法再填寫。"}) : null,
      tasks.length ? null : el("p", {text:"目前沒有需要你填的表。若有疑問請聯絡管理者。"}),
      box,
      n === tasks.length && tasks.length ? el("p", {class:"ok", text:"全部完成了，謝謝你！"}) : null),
    el("p", {class:"small muted center", text:"草稿只存在這台裝置；換手機或電腦填，要從頭開始。"}));
}

/* ---------- 畫面三：填表 ---------- */
function viewForm(kind, ratee, slot = 1){
  const f = FORMS[kind];
  if (!(slot >= 1 && slot <= (f?.multi ? MAX_SELF : 1))) { go("#/tasks"); return }
  if (!f || (kind !== "self" && !S.pairs.some(x => x[0] === kind && x[1] === me && x[2] === ratee)) || (kind === "self" && ratee !== me)) { go("#/tasks"); return }
  if (isDone(kind, me, ratee, slot) || closed()) { go("#/tasks"); return }
  let data; try { data = JSON.parse(store.get(draftKey(kind, ratee, slot)) || "null") } catch(e){}
  data ||= {meta:{}, answers:{}};
  F = {kind, ratee, slot, data};
  const keys = formKeys(kind);
  const saveNote = el("span", {class:"saved"});
  let tSave;
  const save = () => { clearTimeout(tSave); tSave = setTimeout(()=>{ if (F && F.data === data) store.set(draftKey(kind, ratee, slot), JSON.stringify(data)); saveNote.textContent = "已自動存草稿"; }, 400); updateProg(); };

  const head = el("div", {class:"card"},
    el("h2", {text:f.title}),
    el("p", {class:"muted", style:"white-space:pre-line", text:f.intro}),
    kind === "self" ? el("p", {}, "姓名：", el("b", {text:nameOf(me)}), slot > 1 ? `　（第 ${slot} 份自評）` : "") : null,
    f.multi ? el("p", {class:"notice", text:"如果你同時在部門和牧區服事，請一個身份填一份。這份填完後，回到「我的表單」按「＋ 再填一份自評」填另一個身份。"}) : null,
    kind === "down" ? el("p", {}, "主管：", el("b", {text:nameOf(me)}), "　評估對象：", el("b", {text:nameOf(ratee)})) : null,
    kind === "up" ? el("p", {}, "評估的主管：", el("b", {text:nameOf(ratee)})) : null,
    f.meta.map(m => {
      if (m.type === "choice") return el("div", {class:"field"}, el("span", {text:m.label}),
        el("div", {class:"choices"}, m.options.map(o => { const id = `m-${m.k}-${o}`;
          const r = el("input", {type:"radio", name:"m-"+m.k, id, value:o, checked: data.meta[m.k] === o ? true : null, onchange:()=>{ data.meta[m.k] = o; save() }});
          return el("label", {for:id}, r, o) })));
      const inp = el("input", {type:"text", value:data.meta[m.k] || "", placeholder:m.placeholder || null, oninput:ev=>{ data.meta[m.k] = ev.target.value; save() }});
      const chips = (m.suggest || []).map(o => el("button", {type:"button", class:"btn", style:"min-height:34px;padding:4px 12px", onclick:()=>{ inp.value = o; data.meta[m.k] = o; save() }}, o));
      return el("div", {class:"field"}, el("label", {}, el("span", {text:m.label}), inp), chips.length ? el("div", {class:"choices", style:"margin-top:6px"}, chips) : null);
    }),
    el("div", {class:"legend", style:"margin-top:10px"}, SCALE.map(([n, t]) => [el("b", {text:n + " 分"}), el("span", {text:t})]).flat(),
      f.na ? [el("b", {text:"N/A"}), el("span", {text:f.naText})] : []),
    saveNote);

  const body = el("div");
  f.sections.forEach((s, si) => {
    const sec = el("section", {class:"sec"}, el("h3", {text:s.title}));
    if (s.note) sec.append(el("p", {class:"muted small", text:s.note}));
    s.items.forEach((t, i) => {
      const k = `r${si+1}_${i+1}`;
      const hint = el("div", {class:"scale-hint"});
      const opts = SCALE.map(([n]) => n).concat(f.na ? ["N/A"] : []);
      const btns = opts.map(v => el("button", {type:"button", class: v === "N/A" ? "na" : null, "aria-pressed": String(data.answers[k] === v), "aria-label": v === "N/A" ? "不適用" : v + " 分",
        onclick:ev=>{ data.answers[k] = v; btns.forEach(b => b.setAttribute("aria-pressed", String(b === ev.currentTarget))); showHint(); q.classList.remove("miss"); save() }}, String(v)));
      const showHint = () => { const v = data.answers[k]; hint.textContent = v == null ? "" : v === "N/A" ? f.naText : SCALE.find(x => x[0] === v)[1] };
      const q = el("div", {class:"q", id:"q-"+k}, el("p", {class:"qt", text:`${i+1}. ${t}`}), el("div", {class:"scale", role:"group"}, btns), hint);
      showHint(); sec.append(q);
    });
    (s.open || []).forEach((t, i) => {
      const k = `o${si+1}_${i+1}`;
      const ta = el("textarea", {"aria-label":t.split("\n")[0], oninput:ev=>{ data.answers[k] = ev.target.value; save() }});
      ta.value = data.answers[k] || "";
      const [first, ...rest] = t.split("\n");
      sec.append(el("div", {class:"q", id:"q-"+k}, el("p", {class:"qt"}, s.items.length ? (s.open.length > 1 ? `開放題 ${i+1}：` : "開放題：") : `${i+1}. `, first), rest.length ? el("p", {class:"small muted", text:rest.join("\n")}) : null, ta));
    });
    body.append(sec);
  });
  app.replaceChildren(el("p", {}, el("button", {class:"btn link", type:"button", onclick:()=>go("#/tasks")}, "‹ 回到我的表單")), head, body);
  window.scrollTo(0, 0);

  const prog = $("#prog");
  function updateProg(){
    const done = keys.r.filter(k => data.answers[k] != null).length;
    const od = keys.o.filter(k => (data.answers[k] || "").trim()).length;
    prog.replaceChildren(`評分 ${done}/${keys.r.length}　文字題 ${od}/${keys.o.length}`, el("div", {class:"bar"}, el("i", {style:`width:${Math.round(100 * (done + od) / (keys.r.length + keys.o.length || 1))}%`})));
  }
  updateProg();
  $("#dock").hidden = false;
  $("#submit").onclick = submit;
}

async function submit(){
  const {kind, ratee, slot, data} = F, f = FORMS[kind], keys = formKeys(kind);
  const missR = keys.r.filter(k => data.answers[k] == null);
  const missMeta = f.meta.filter(m => !(data.meta[m.k] || "").trim());
  if (missR.length || missMeta.length){
    document.querySelectorAll(".q.miss").forEach(n => n.classList.remove("miss"));
    missR.forEach(k => $("#q-" + k)?.classList.add("miss"));
    const msg = [missMeta.length ? `請填寫：${missMeta.map(m => m.label).join("、")}` : "", missR.length ? `還有 ${missR.length} 題評分沒有選（紅框）` : ""].filter(Boolean).join("\n");
    alert(msg);
    (missR.length ? $("#q-" + missR[0]) : app).scrollIntoView({behavior:"smooth", block:"center"});
    return;
  }
  const missO = keys.o.filter(k => !(data.answers[k] || "").trim());
  if (missO.length && !confirm(`還有 ${missO.length} 題文字題沒有寫。\n文字回饋對成長很有幫助，確定就這樣送出嗎？`)) {
    $("#q-" + missO[0])?.scrollIntoView({behavior:"smooth", block:"center"}); return;
  }
  if (!confirm(`確定送出「${f.title}${kind === "self" ? (data.meta.dept ? "（" + data.meta.dept + "）" : "") : "：" + nameOf(ratee)}」嗎？\n送出後就不能再修改，也不會再顯示內容。`)) return;
  const btn = $("#submit"); btn.disabled = true; btn.textContent = "送出中…";
  const answers = {}; [...keys.r, ...keys.o].forEach(k => { if (data.answers[k] != null) answers[k] = data.answers[k] });
  const args = {p_cycle: CFG.cycle, p_kind: kind, p_rater: me, p_ratee: ratee, p_meta: data.meta, p_answers: answers};
  if (slot > 1) args.p_slot = slot;
  const {error} = await sb.rpc("sr_submit", args);
  btn.disabled = false; btn.textContent = "送出";
  if (error){ alert("送出失敗：" + (error.message || "請稍後再試") + "\n你的內容還保留在這台裝置上。"); return }
  store.del(draftKey(kind, ratee, slot));
  S.done.push([kind, me, ratee, slot]); F = null; $("#dock").hidden = true;
  app.replaceChildren(el("div", {class:"card center"}, el("div", {class:"big-ok", text:"✓"}), el("h2", {text:"已送出，謝謝你！"}),
    el("p", {class:"muted", text:"內容只有執行牧師看得到。"}),
    el("button", {class:"btn primary", type:"button", onclick:()=>go("#/tasks")}, "回到我的表單")));
  window.scrollTo(0, 0);
}

/* ---------- 路由 ---------- */
function go(h){ if (location.hash === h) route(); else location.hash = h }
function route(){
  const p = location.hash.replace(/^#\/?/, "").split("/");
  if (!me || !S.people.some(x => x.id === me)) { me = null; return viewWho() }
  if (p[0] === "form") return viewForm(p[1], +p[2], +(p[3] || 1));
  return viewTasks();
}
window.addEventListener("hashchange", () => {
  if (F && location.hash !== `#/form/${F.kind}/${F.ratee}` + (F.slot > 1 ? `/${F.slot}` : "")) F = null;
  route();
});
(async () => {
  if (!await load()) return;
  const saved = +store.get("sr:me"); if (saved) me = saved;
  route();
})();
