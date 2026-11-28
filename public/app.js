const $ = s => document.querySelector(s);
const money = n => Number(n).toLocaleString('hu-HU') + ' Ft';
const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let cars = [], user = null;
async function api(url, data) {
  const response = await fetch('/api' + url, data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Hiba történt.');
  return body;
}
function notice(text) { const box = $('#notice'); box.textContent = text; box.style.display = 'block'; clearTimeout(notice.timer); notice.timer = setTimeout(() => box.style.display = 'none', 6000); }
async function run(action) { try { await action(); } catch (error) { notice(error.message || 'Nem sikerült kapcsolódni a szerverhez.'); } }
function showCars() {
  const category = $('#category').value, max = Number($('#max-price').value);
  const filtered = cars.filter(c => (!category || c.category === category) && (!max || c.daily_price <= max));
  $('#count').textContent = `${filtered.length} autó`;
  $('#cars').innerHTML = filtered.length ? filtered.map(c => `<article class="car"><img src="${escapeHtml(c.image_url)}" alt="${escapeHtml(c.brand + ' ' + c.model)}"><div class="car-body"><span class="category">${escapeHtml(c.category)}</span><h3>${escapeHtml(c.brand)} ${escapeHtml(c.model)}</h3><p class="specs">${c.year} &nbsp; / &nbsp; ${escapeHtml(c.fuel)} &nbsp; / &nbsp; ${escapeHtml(c.transmission)}</p><div class="price"><div><strong>${money(c.daily_price)}</strong><small>naponta</small></div><div><strong>${money(c.sale_price)}</strong><small>vételár</small></div></div><button class="button" data-car="${c.id}">Részletek és foglalás</button></div></article>`).join('') : '<p>Nincs a feltételeknek megfelelő autó.</p>';
}
function historyRental(r) {
  const payment = r.payment_status ? ` · Fizetés: ${escapeHtml(r.payment_status)}${r.payment_reference ? ` (${escapeHtml(r.payment_reference)})` : ''}` : '';
  const paymentButton = r.status === 'fizetésre vár' && r.payment_status === 'függőben' ? `<button class="button small" data-pay="${r.id}">Szimulált fizetés</button>` : '';
  return `<article class="history-item"><strong>${escapeHtml(r.brand)} ${escapeHtml(r.model)}</strong><span>${r.start_date} – ${r.end_date}, ${money(r.total)}</span><span class="status">${escapeHtml(r.status)}${payment}</span>${paymentButton}</article>`;
}
async function loadHistory() {
  const h = await api('/history'); const target = $('#history'); if (!target) return;
  target.innerHTML = '<h4>Bérlések</h4>' + (h.rentals.length ? `<div class="history-list">${h.rentals.map(historyRental).join('')}</div>` : '<p>Még nincs bérlésed.</p>') + '<h4>Vásárlási érdeklődések és tranzakciók</h4>' + (h.purchases.length ? `<div class="history-list">${h.purchases.map(p => { const pay = p.payment_status ? ` · Fizetés: ${escapeHtml(p.payment_status)}${p.payment_reference ? ` (${escapeHtml(p.payment_reference)})` : ''}` : ''; const button = p.status === 'jóváhagyva' && p.payment_status !== 'sikeres' ? `<button class="button small" data-purchase-pay="${p.id}">Elfogadás és fizetés</button>` : ''; return `<article class="history-item"><strong>${escapeHtml(p.brand)} ${escapeHtml(p.model)}</strong><span>${money(p.sale_price)} · <span class="status">${escapeHtml(p.status)}${pay}</span></span>${button}</article>`; }).join('')}</div>` : '<p>Még nincs érdeklődésed.</p>');
  target.querySelectorAll('[data-purchase-pay]').forEach(button => button.onclick = () => run(async () => {
    const method = window.confirm('OK: bankkártyás, Mégse: átutalásos szimuláció.') ? 'bankkártya' : 'átutalás';
    const result = await api(`/payments/purchases/${button.dataset.purchasePay}`, { paymentMethod: method });
    notice(`${result.message} Hivatkozás: ${result.reference}`);
    await loadHistory(); await loadNotifications();
  }));
  target.querySelectorAll('[data-pay]').forEach(button => button.onclick = () => run(async () => {
    const method = window.confirm('OK: bankkártyás, Mégse: átutalásos szimuláció.') ? 'bankkártya' : 'átutalás';
    const result = await api(`/payments/rentals/${button.dataset.pay}`, { paymentMethod: method });
    notice(`${result.message} Hivatkozás: ${result.reference}`); await loadHistory(); await loadNotifications();
  }));
}
async function loadNotifications() {
  const target = $('#notifications'); if (!target || !user) return;
  const notifications = await api('/notifications');
  target.innerHTML = `<div class="account-title"><h3>Értesítések</h3>${notifications.some(n => !n.is_read) ? '<button id="read-notifications" class="text-button">Mind olvasott</button>' : ''}</div>` + (notifications.length ? `<div class="notification-list">${notifications.map(n => `<article class="notification ${n.is_read ? '' : 'unread'}"><p>${escapeHtml(n.message)}</p><small>${escapeHtml(n.created_at)}</small></article>`).join('')}</div>` : '<p>Még nincs értesítésed.</p>');
  const read = $('#read-notifications'); if (read) read.onclick = () => run(async () => { await api('/notifications/read', {}); await loadNotifications(); });
}
function account() {
  if (user) {
    $('#account').innerHTML = `<p>Szia, <strong>${escapeHtml(user.name)}</strong>!${user.role === 'admin' ? ' <span class="badge">Rendszergazda</span>' : ''}</p><button id="logout" class="button">Kijelentkezés</button><div id="notifications" class="account-block">Betöltés...</div><div id="history" class="account-block">Betöltés...</div>${user.role === 'admin' ? '<div id="admin" class="account-block">Adminisztráció betöltése...</div>' : ''}`;
    $('#logout').onclick = () => run(async () => { await api('/logout', {}); user = null; account(); notice('Kijelentkeztél.'); });
    run(loadHistory); run(loadNotifications); if (user.role === 'admin') run(loadAdmin);
    return;
  }
  $('#account').innerHTML = `<div class="account-grid"><form id="login" class="auth-form"><h3>Bejelentkezés</h3><label>E-mail<input name="email" type="email" required></label><label>Jelszó<input name="password" type="password" required></label><button class="button">Belépés</button></form><form id="register" class="auth-form"><h3>Regisztráció</h3><label>Név<input name="name" minlength="2" maxlength="100" required></label><label>E-mail<input name="email" type="email" required></label><label>Jelszó (legalább 8 karakter)<input name="password" type="password" minlength="8" required></label><button class="button">Regisztráció</button></form></div>`;
  $('#login').onsubmit = e => { e.preventDefault(); run(async () => { user = await api('/login', Object.fromEntries(new FormData(e.target))); account(); notice('Sikeres bejelentkezés.'); }); };
  $('#register').onsubmit = e => { e.preventDefault(); run(async () => { const result = await api('/register', Object.fromEntries(new FormData(e.target))); e.target.reset(); notice(result.message); }); };
}
function requestCard(type, item) {
  const details = type === 'rental' ? `${item.start_date} – ${item.end_date}; ${money(item.total)}` : `Vételár: ${money(item.sale_price)}`;
  return `<article class="request"><strong>${escapeHtml(item.brand)} ${escapeHtml(item.model)}</strong><span>${escapeHtml(item.user_name)} · ${escapeHtml(item.user_email)}</span><span>${details}</span><div><button class="button small" data-decision="approve" data-type="${type}" data-id="${item.id}">Jóváhagyás</button><button class="button small secondary" data-decision="reject" data-type="${type}" data-id="${item.id}">Elutasítás</button></div></article>`;
}
async function loadAdmin() {
  const result = await api('/admin/requests'); const target = $('#admin'); if (!target) return;
  target.innerHTML = `<h3>Jóváhagyásra váró kérések</h3><h4>Foglalások</h4>${result.rentals.length ? result.rentals.map(item => requestCard('rental', item)).join('') : '<p>Nincs függő foglalás.</p>'}<h4>Vásárlási érdeklődések</h4>${result.purchases.length ? result.purchases.map(item => requestCard('purchase', item)).join('') : '<p>Nincs függő érdeklődés.</p>'}`;
  target.querySelectorAll('[data-decision]').forEach(button => button.onclick = () => run(async () => {
    const noun = button.dataset.type === 'rental' ? 'foglalást' : 'érdeklődést';
    if (!window.confirm(`Biztosan ${button.dataset.decision === 'approve' ? 'jóváhagyod' : 'elutasítod'} a ${noun}?`)) return;
    const result = await api(`/admin/${button.dataset.type === 'rental' ? 'rentals' : 'purchases'}/${button.dataset.id}/${button.dataset.decision}`, {});
    notice(result.message); await loadAdmin();
  }));
}
async function showReviews(id) { const reviews = await api('/reviews/' + id); $('#reviews').innerHTML = reviews.length ? reviews.map(r => `<div class="review"><strong>${escapeHtml(r.name)} · ${r.rating}/5</strong><p>${escapeHtml(r.text)}</p></div>`).join('') : '<p>Még nincs vélemény.</p>'; }
function detail(c) {
  $('#detail-content').innerHTML = `<p class="label">${escapeHtml(c.category)}</p><h2>${escapeHtml(c.brand)} ${escapeHtml(c.model)}</h2><p>${c.year} / ${escapeHtml(c.fuel)} / ${escapeHtml(c.transmission)} / ${Number(c.mileage).toLocaleString('hu-HU')} km</p><p><strong>${money(c.daily_price)} / nap</strong> &nbsp; Vételár: ${money(c.sale_price)}</p><div class="detail-grid"><form id="rent"><h3>Bérlés</h3><label>Átvétel<input type="date" name="start" required></label><label>Leadás<input type="date" name="end" required></label><p>7 naptól 10%, 30 naptól 20% kedvezmény. A leadás napja nem számít bérleti napnak. A foglalást először egy adminisztrátor hagyja jóvá.</p><output id="rent-total">Válassz időszakot!</output><button class="button">Foglalási igény küldése</button></form><form id="purchase"><h3>Vásárlás</h3><p>Jelezd, ha érdekel az autó. A kérésedet adminisztrátor kezeli, majd értesítést kapsz. Ez nem jár fizetéssel vagy vásárlási kötelezettséggel.</p><button class="button">Érdekel az autó</button></form></div><section class="reviews"><h3>Vélemények</h3><div id="reviews">Betöltés...</div><form id="review-form"><label>Értékelés<select name="rating"><option value="5">5 – kiváló</option><option value="4">4 – jó</option><option value="3">3 – megfelelő</option><option value="2">2 – gyenge</option><option value="1">1 – rossz</option></select></label><label>Vélemény<textarea name="text" minlength="3" maxlength="1000" required></textarea></label><p><button class="button">Vélemény mentése</button></p></form></section>`;
  const rent = $('#rent'); rent.oninput = () => { const f = new FormData(rent), days = (Date.parse(f.get('end')) - Date.parse(f.get('start'))) / 86400000; $('#rent-total').textContent = days > 0 && days <= 365 ? `${days} nap: ${money(Math.round(days * c.daily_price * (days >= 30 ? .8 : days >= 7 ? .9 : 1)))}` : 'Válassz érvényes időszakot!'; };
  rent.onsubmit = e => { e.preventDefault(); run(async () => { const result = await api('/rentals', { carId: c.id, ...Object.fromEntries(new FormData(rent)) }); notice(result.message); if (user) loadHistory(); }); };
  $('#purchase').onsubmit = e => { e.preventDefault(); run(async () => { const result = await api('/purchases', { carId: c.id }); notice(result.message); if (user) loadHistory(); }); };
  $('#review-form').onsubmit = e => { e.preventDefault(); run(async () => { const result = await api('/reviews', { carId: c.id, ...Object.fromEntries(new FormData(e.target)) }); e.target.reset(); notice(result.message); await showReviews(c.id); }); };
  $('#detail').showModal(); run(() => showReviews(c.id));
}
$('#cars').onclick = e => { const button = e.target.closest('[data-car]'); if (button) detail(cars.find(c => c.id === Number(button.dataset.car))); };
$('#detail .close').onclick = () => $('#detail').close();
$('#category').onchange = showCars; $('#max-price').oninput = showCars;
$('#loan').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target), amount = Number(f.get('amount')), deposit = Number(f.get('deposit')), interest = Number(f.get('interest')) / 1200, months = Number(f.get('months')), principal = amount - deposit; if (principal < 0 || !Number.isInteger(months) || months < 1) { $('#loan-result').textContent = 'Ellenőrizd az összegeket!'; return; } const monthly = interest === 0 ? principal / months : principal * interest / (1 - Math.pow(1 + interest, -months)); $('#loan-result').textContent = `Kb. ${money(Math.round(monthly))} / hó`; };
if (!localStorage.getItem('cookie-info')) $('#cookies').hidden = false;
$('#cookie-ok').onclick = () => { localStorage.setItem('cookie-info', '1'); $('#cookies').hidden = true; };
run(async () => { const [list, me] = await Promise.all([api('/cars'), api('/me')]); cars = list; user = me; [...new Set(cars.map(c => c.category))].forEach(category => $('#category').add(new Option(category, category))); showCars(); account(); });
