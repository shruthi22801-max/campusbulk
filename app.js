const $ = (q) => document.querySelector(q);
const STEPS = ["Plan", "Match", "Approve", "Fund & Lock", "Deliver", "Invoice"];
const approver = location.pathname === "/approve";
let s, mcp, step = 0, panelId = "dabba";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rs = (paise) => "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (d) => new Date(d + "T00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const SIM = '<span class="sim">Simulated</span>';

async function api(name, body) {
  const res = await fetch("/api/" + name, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
function fail(message) { $("#error").textContent = message || ""; $("#error").hidden = !message; if (message) $("#error").scrollIntoView({ block: "nearest" }); }
async function act(name, body = {}, next) {
  try { s = await api(name, body); fail(); if (next !== undefined) go(next); else draw(); }
  catch (e) { fail(e.message === "Failed to fetch" ? "The demo server is not running. Start it again, then reload." : e.message); }
}
function go(n) { step = n; draw(); scrollTo(0, 0); }

// The furthest step the order has reached.
function reach() {
  if (s.locked) return s.delivered >= s.timeline.length ? 5 : 4;
  if (s.approval.status === "approved") return 3;
  return s.chosen ? 2 : s.planned ? 1 : 0;
}

function lines(q) {
  return `<div class="scroll"><table>
    <tr><td>Food and packaging for ${q.heads}</td><td class="n">${rs(q.food)}</td></tr>
    <tr><td>GST on food, ${s.rules.food_gst_pct}%</td><td class="n">${rs(q.food_gst)}</td></tr>
    <tr><td>One scheduled delivery</td><td class="n">${rs(q.delivery)}</td></tr>
    <tr><td>GST on delivery, ${s.rules.delivery_gst_pct}%</td><td class="n">${rs(q.delivery_gst)}</td></tr>
    <tr class="total"><td>Total, ${rs(q.per_head)} a head</td><td class="n">${rs(q.total)}</td></tr></table></div>`;
}
const summary = () => { const e = s.event; return `${esc(e.title)} · ${e.heads} meals · ${e.veg} veg / ${e.heads-e.veg} non-veg · ${day(e.date)}, ${e.time} · ${esc(e.venue)}`; };

function planView() {
  const e = s.event;
  return `<h1>Plan your event</h1><p class="lead">One kitchen. One delivery. Your college pays from society funds.</p>
  <form class="card" data-form="plan"><div class="form">
    <label>Event<input name="title" value="${esc(e.title)}" required maxlength="80"></label><label>Venue<input name="venue" value="${esc(e.venue)}" required maxlength="80"></label>
    <label>Date<input type="date" name="date" value="${e.date}" required></label>
    <label>Time<input type="time" name="time" value="${e.time}" required></label>
    <label>Budget per person (₹)<input type="number" name="budget" value="${e.budget}" min="1" max="2000" step="any" required></label>
    <label>People<input type="number" name="heads" value="${e.heads}" min="30" max="150" required></label>
    <label>Vegetarian meals<input type="number" name="veg" value="${e.veg}" min="0" max="150" required></label>
  </div><div class="row"><button class="go">Find kitchens</button><span id="split"></span></div></form>
  <details><summary>Other event sizes</summary><button class="text" id="large">Load TechFest for 120 guests</button>
  <p class="soft">The 120-guest example assumes a larger Dabba Garam slot of 132 meals including the buffer.</p></details>`;
}

function matchView() {
  const e=s.event;
  const cards=s.matches.map((k,i)=>`<article class="card ${i?'':'best'}">
    <div class="head"><h3>${esc(k.name)}</h3>${i?'': '<span class="sim">Best match</span>'}</div>
    <p class="soft">Up to ${k.capacity} meals · ${k.slot_start}–${k.slot_end} · ${k.distance_km} km</p>
    <div class="head"><div><span class="price">${rs(k.quote.per_head)}</span> / person<br>${rs(k.quote.total)} all-in</div>
    <button class="${i?'plain':'go'}" data-detail="${k.id}">View quote</button></div></article>`).join('');
  return `<h1>Matched kitchens (${s.matches.length})</h1><p class="lead">${summary()} · ₹${e.budget} per person</p>
  <p class="notice">Illustrative offers only. Restaurants have not confirmed these rates or capacities.</p>
  ${cards || '<button class="plain" data-go="0">Change the plan</button>'}
  ${s.rejected.length?'<h2>Excluded ('+s.rejected.length+')</h2>':''}
  ${s.rejected.map(k=>`<div class="card"><div class="head"><h3>${esc(k.name)}</h3><b>${rs(k.quote.per_head)} / person</b></div>
  ${k.reasons.map(r=>`<div class="why">${esc(r)}</div>`).join('')}</div>`).join('')}
  <details class="soft"><summary>How kitchens qualify</summary>We check capacity with a 10% buffer, dietary options, slot, notice, distance and budget. Eligible kitchens are sorted by all-in cost, then distance.</details>
  ${mcpView()}`;
}

function detailView(k) {
  return `<h1>Quote &amp; details</h1><p class="lead">${summary()}</p>
  <article class="card"><div class="head"><h3>${esc(k.name)}</h3>${SIM}</div>
  <p>${k.quote.heads} meals × ${rs(k.quote.per_head)} all-in · Capacity ${k.capacity}</p>
  <p>Delivery window · ${windowLabel()}</p>${lines(k.quote)}
  <div class="row"><button class="go" data-choose="${k.id}">Request approval</button><button class="plain" data-go="1">Back to kitchens</button></div></article>`;
}
function windowLabel(){
 const [h,m]=s.event.time.split(':').map(Number);
 const start=(h*60+m+1410)%1440;
 return String(Math.floor(start/60)).padStart(2,'0')+':'+String(start%60).padStart(2,'0')+' – '+s.event.time;
}

function mcpView() {
  if (!mcp || (!mcp.restaurants.length && !mcp.menus.length)) return "";
  const live = mcp.source === "live";
  return `<section class="live"><div class="head"><h2>Real restaurants near campus</h2><span class="real">${live ? "Live" : "Saved"} Swiggy MCP data</span></div>
  <p class="soft">From <code>search_restaurants</code>, query “thali”, ${esc(mcp.when || "no saved file found")}. This search is for reference only. All event offers above are simulated independently.</p>
  ${mcp.fallback ? '<div class="note">The live search did not work, so this is the saved result.</div>' : ""}
  <div class="scroll"><table><thead><tr><th>Restaurant</th><th>Distance</th><th>Rating</th><th>When searched</th></tr></thead>
  ${mcp.restaurants.map((r) => `<tr><td>${esc(r.name)}<br><span class="soft">${esc(r.area)}</span></td><td>${esc(r.km)} km</td><td>${esc(r.rating)}</td><td>${r.status === "OPEN" ? "Open" : esc(r.status)}</td></tr>`).join("")}</table></div>
  <div class="menus">${mcp.menus.map((m) => `<div><b>${esc(m.name)}</b><ul>${m.items.map((i) => `<li><span>${esc(i.name)} (${i.veg ? "veg" : "non-veg"})</span><span>₹${esc(i.price)}</span></li>`).join("")}</ul><span class="soft">Saved ${esc(m.when)}</span></div>`).join("")}</div>
  <p class="soft" style="margin-top:12px">Menu prices from <code>get_restaurant_menu</code>, before delivery and taxes. They are not bulk quotes.</p>
  <button class="plain" id="live">Run a live search</button></section>`;
}

function approveView() {
  const a = s.approval, link = location.origin + "/approve";
  const text = { pending: "Waiting for the approver.", approved: "Approved.", rejected: "Rejected: " + (a.reason || "") }[a.status] || "";
  return `<h1>Faculty approval</h1><p class="lead">${summary()}</p>
  <div class="card"><div class="head"><h3>${esc(s.chosen.name)}</h3>${SIM}</div>${lines(s.quote)}</div>
  <div class="note ${a.status === "rejected" ? "warn" : ""}"><b>${esc(text)}</b>${a.again ? ` ${esc(a.again)}, so it needs approval again.` : ""}</div>
  ${a.status === "pending" ? `<p>Approval link: <a href="/approve">${esc(link)}</a><br><span class="soft">Anyone with this link can approve in this demo.</span></p><div class="row"><a class="go" href="/approve">Open as the approver</a></div>` : ""}
  ${a.status === "rejected" ? '<div class="row"><button class="go" data-go="1">Choose another kitchen</button><button class="plain" data-go="0">Change the plan</button></div>' : ""}
  ${a.status === "approved" ? '<div class="row"><button class="go" data-go="3">Continue</button></div>' : ""}`;
}

function approverPage() {
  const a = s.approval;
  if(s.locked) return `<h1>Faculty updates</h1><p>${summary()}</p><p>${s.delayed?'Delivery delayed by 15 minutes · ':''}${s.delivered?esc(s.timeline[s.delivered-1].text):'Order locked'}</p><a href="/">Back to the organiser</a>`;
  if (a.status !== "pending") return `<h1>${a.status === "approved" ? "Approved by Faculty" : a.status === "rejected" ? "Quote rejected" : "No quote is waiting"}</h1>
    ${a.status === "approved" ? `<p>${esc(s.approver)} · ${a.heads} meals · ${rs(a.total)}</p>` : a.reason ? `<p>Reason: ${esc(a.reason)}</p>` : ""}<a class="go" href="/">Back to the organiser</a>`;
  return `<h1>Approval request</h1><p class="lead">You are viewing this as ${esc(s.approver)}. ${SIM}</p>
  <div class="card"><h3>${esc(s.event.society)}</h3><p>${summary()}</p>
  <h3>${esc(s.chosen.name)}</h3><p class="soft">${esc(s.chosen.menu)}</p>${lines(s.quote)}
  <p class="soft" style="margin-top:10px">Budget: ₹${s.event.budget} a head. Bill to: ${esc(s.invoice.billed_to)}, reference ${esc(s.event.title)}.</p></div>
  <div class="note">${policy()} Any change to the meal count or split requires a new quote and faculty approval. Accounts must still confirm funds.</div>
  <label>Reason, if rejecting<input id="reason" maxlength="200" placeholder="For example, over the event budget"></label>
  <div class="row"><button class="go" data-decide="approve">${s.late?"Approve exception":"Approve"}</button><button class="bad" data-decide="reject">Reject</button></div>`;
}

function policy(){
 return s.approval.exception ? "Faculty exception approved within 24 hours." : s.late ? "Inside 24 hours · Faculty exception required." : "Standard approval valid till "+s.deadline+".";
}
function lockView() {
  const a = s.approval, q = s.quote;
  return `<h1>${s.locked ? "Order locked" : "Fund &amp; lock"}</h1><p class="lead">${summary()}</p>
  <div class="note">Approved by Faculty · ${esc(s.approver)} · ${rs(a.total)}<br>${policy()}</div>
  ${s.locked ? "" : `<form class="card" data-form="headcount"><div class="form">
    <label>People<input type="number" name="heads" value="${q.heads}" min="30" max="150" required></label>
    <label>Vegetarian meals<input type="number" name="veg" value="${s.event.veg}" min="0" max="150" required></label></div>
    <div class="row"><button class="plain">Update quote</button></div>
    <p class="soft" style="margin:10px 0 0">Any change requires a fresh faculty decision, including changes within 24 hours.</p></form>`}
  <div class="card"><div class="head"><h3>Current quote: ${q.heads} people</h3>${SIM}</div>${lines(q)}</div>
  <div class="card funds"><div class="head"><h3>Society funds</h3>${SIM}</div>
  <p class="soft">Faculty approved the quote. Accounts must confirm the exact amount before the kitchen receives the order.</p>
  <div class="head"><b>College pays</b><b>${rs(q.total)}</b></div><div class="head"><b>Organiser pays</b><b>₹0</b></div>
  ${s.funded ? '<div class="note">✓ Payment confirmed · Society funds</div>' : '<div class="row"><button class="plain" data-fund>Confirm funds as accounts</button></div>'}
  </div>
  <div class="row">${s.locked ? '<button class="go" data-go="4">See delivery</button>' : `<button class="go" data-lock ${s.funded ? "" : "disabled"}>Lock order for ${q.heads}</button><button class="text" id="unavailable">Simulate kitchen unavailability</button>`}</div>`;
}

function deliverView() {
  const all = s.delivered >= s.timeline.length;
  return `<h1>${all ? "Delivered" : "Order tracking"}</h1><p class="lead">${summary()}</p>
  <div class="card"><div class="head"><h3>${esc(s.chosen.name)}</h3>${SIM}</div>
  <div class="note">Order locked · Payment confirmed · ${rs(s.quote.total)}</div>
  ${s.delayed?'<p class="why">15-minute delay · Organiser and faculty notified in simulation</p>':''}
  <ol class="time">${s.timeline.map((t, i) => `<li class="${i < s.delivered ? "done" : ""}"><span>${t.time}</span><span>${esc(t.text)}</span></li>`).join("")}</ol></div>
  ${s.delivered===4?`<label>Handover OTP · Demo code 4821<input id="otp" inputmode="numeric" maxlength="4" autocomplete="off"></label>`:''}
  <div class="row">${all ? '<button class="go" data-go="5">View invoice</button>' : s.delivered===4?'<button class="go" data-advance>Confirm delivery</button>':'<button class="go" data-advance>Show next update</button>'}</div>
  <p class="soft" style="margin-top:12px">${all?'Delivery confirmed · Demo OTP 4821 · Invoice preview shared with accounts':s.delayed?'Updated delivery estimate':'Simulated tracking · <button class="text" id="delay">Simulate 15-minute delay</button>'}</p>`;
}

function closeView() {
  const v = s.invoice;
  return `<h1>GST invoice preview</h1><p class="lead">Shared with college accounts in this simulation. ${SIM}</p>
  <div class="card"><div class="stamp">PREVIEW: NOT A TAX INVOICE</div><div class="scroll"><table>
    <tr><td>Preview number</td><td>${esc(v.number)}</td></tr><tr><td>Issued by</td><td>${esc(s.chosen.name)} (illustrative)</td></tr>
    <tr><td>Billed to</td><td>${esc(v.billed_to)}</td></tr><tr><td>Reference</td><td>${esc(s.event.title)} · ${esc(s.event.society)}</td></tr>
    <tr><td>Kitchen</td><td>${esc(s.chosen.name)}</td></tr><tr><td>Event</td><td>${summary()}</td></tr>
    <tr><td>GSTINs, service codes, signature</td><td>Left blank in this preview</td></tr></table></div>
    <div style="margin-top:14px">${lines(s.quote)}</div></div>
  <button id="print" class="plain">Print preview</button><p class="soft">Illustrative GST breakdown. College acceptance remains unverified.</p>
  <div class="card"><h3>Plan the next event</h3>
  <p>Rate this delivery</p>${[1,2,3,4,5].map(n=>`<button class="${s.rating===n?'go':'plain'}" data-rate="${n}">${n}</button>`).join(' ')}
  <p class="soft">${s.rating?'Rating saved · '+s.rating+'/5':'1 = poor · 5 = excellent'}</p>
  <button id="repeat" class="go">Reuse event next week</button></div>`;
}

function panel() {
  const k = s.kitchens.find((x) => x.id === panelId);
  const f = (label, name, type, extra = "") => `<label>${label}<input type="${type}" name="${name}" value="${esc(k[name])}" ${extra} required></label>`;
  const c = (label, name) => `<label><input type="checkbox" name="${name}" ${k[name] ? "checked" : ""}>${label}</label>`;
  return `<div class="context"><span class="eyebrow">Event budget</span><div class="price" id="budgetTotal"></div>
  <p class="soft">Maximum including delivery and taxes</p><hr>
  <h3>How you pay</h3><p>Faculty approves the quote. Accounts confirms society funds. Only then can you lock the order.</p>
  <a href="/invite" class="text">Society invite</a><p class="soft">Planning for 30–150 guests · One kitchen within 3 km</p></div>
  <details id="restaurant"><summary>Restaurant panel</summary>
  <form data-form="kitchen"><div class="form">
  <label class="wide">Kitchen<select id="pick">${s.kitchens.map((x) => `<option value="${x.id}" ${x.id === panelId ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
  ${f("Slot from", "slot_start", "time")}${f("Slot to", "slot_end", "time")}
  ${f("Meals per slot", "capacity", "number", 'min="0" max="500"')}${f("Notice (hours)", "notice_hours", "number", 'min="0" max="168"')}
  <label class="wide">All-in price per person (₹)<input type="number" name="bulk_price" value="${k.bulk_price}" min="1" max="2000" step="any" required></label>
  ${c("Veg", "veg")}${c("Non-veg", "nonveg")}</div><div class="row"><button class="go">Save and update matches</button></div></form>
  <p class="soft" style="margin:10px 0 0">A quote already sent for approval keeps its price.</p></details>`;
}

function budgetPreview() {
  const el = $("#budgetTotal"), f = $('form[data-form="plan"]');
  if(f) $('#split').textContent = Math.max(0,f.elements.heads.value-f.elements.veg.value)+' non-veg meals';
  if (el) el.textContent = rs(Math.round((f ? f.elements.budget.value : s.event.budget)*100)*(f ? f.elements.heads.value : s.event.heads));
}
function drawPanel(){
  const open = $("#restaurant")?.open;
  $("#panel").innerHTML = panel();
  $("#restaurant").open = Boolean(open);
  budgetPreview();
}
document.addEventListener("input", e=>{
  if(e.target.closest('[data-form="plan"]')) budgetPreview();
  if(e.target.closest('[data-form="headcount"]')){
    const dirty = [...e.target.form.elements].some(el=>el.name && +el.value!==s.event[el.name]);
    const fund = $('[data-fund]');
    if(fund) fund.disabled=dirty;
    $('[data-lock]').disabled=dirty || !s.funded;
  }
});
function draw() {
  if (approver) { $("#steps").hidden = $("#panel").hidden = true; $("main").className = "solo"; $("#main").innerHTML = approverPage(); return; }
  if(location.pathname==="/invite"){
    $("#steps").hidden = $("#panel").hidden = true;
    $("main").className="solo";
    $("#main").innerHTML=`<div class="card"><span class="eyebrow">Society invite · Local preview</span><h1>${esc(s.event.society)}</h1><p>${summary()}</p><a class="go" href="/">Open Campus Bulk</a></div>`;
    return;
  }
  const far = reach();
  if (step > far) step = far;
  $("#steps").innerHTML = STEPS.map((n, i) => `<button data-go="${i}" ${i > far || (s.locked && i < 3) ? "disabled" : ""} class="${i === step ? "now" : i < far ? "done" : ""}" ${i === step ? 'aria-current="step"' : ""}>${i + 1}. ${n}</button>`).join("");
  $("#main").innerHTML = [planView, matchView, approveView, lockView, deliverView, closeView][step]();
  const showPanel = step < 2;
  $("#panel").hidden = !showPanel;
  $("main").className = showPanel ? "" : "solo";
  if (showPanel) drawPanel();
}

document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.go) { fail(); go(+d.go); }
  else if (d.detail) { $("#main").innerHTML=detailView(s.matches.find(k=>k.id===d.detail)); $("#panel").hidden=true; $("main").className="solo"; scrollTo(0,0); }
  else if (b.id==="large" || b.id==="repeat") act("template",{large:b.id==="large"},0);
  else if (b.id==="unavailable") act("unavailable",{},1);
  else if (b.id==="print") window.print();
  else if (b.id==="delay") act("delay");
  else if (d.rate) act("rate",{rating:d.rate});
  else if (d.choose) act("choose", { id: d.choose }, 2);
  else if (d.decide) act("approve", { decision: d.decide, exception: s.late, reason: $("#reason").value });
  else if ("fund" in d) act("fund", {total:s.quote.total});
  else if ("lock" in d) act("lock", {}, 4);
  else if ("advance" in d) act("advance",{otp:$("#otp")?.value});
  else if (b.id === "reset") { await act("reset", {}, 0); if (location.pathname!=="/") location.href = "/"; }
  else if (b.id === "live") {
    b.disabled = true; b.textContent = "Searching…";
    try { mcp = await api("mcp-live", {}); } catch { mcp.fallback = true; }
    draw();
  }
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target, name = form.dataset.form, body = Object.fromEntries(new FormData(form));
  if (name === "kitchen") Object.assign(body, { id: panelId, veg: form.elements.veg.checked, nonveg: form.elements.nonveg.checked });
  act(name, body, name === "plan" ? 1 : name==="headcount" ? 3 : undefined);
});
document.addEventListener("change", (e) => { if (e.target.id === "pick") { panelId = e.target.value; drawPanel(); } });

(async () => {
  try { [s, mcp] = await Promise.all([api("state"), api("mcp")]); step = reach(); draw(); }
  catch { fail("The demo server is not running. Start it again, then reload."); }
})();
// Pick up a decision made in another tab.
setInterval(async () => {
  if(approver && s && s.approval.status==="approved"){
    try {const fresh=await api("state"); if(JSON.stringify(fresh)!==JSON.stringify(s)){s=fresh;draw();}}catch{}
    return;
  }
  if (approver || !s || step !== 2 || s.approval.status !== "pending") return;
  try { const fresh = await api("state"); if (fresh.approval.status !== "pending") { s = fresh; draw(); } } catch {}
}, 2000);
