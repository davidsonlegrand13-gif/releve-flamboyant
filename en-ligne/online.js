/* Flamboyant — version en ligne : comptes, rôles (direction / professeur), synchronisation Firebase. */
(function () {
  const CFG = window.APP_CONFIG || {};
  if (!CFG.firebase && !window.FakeCloud) return; // appli locale : rien ne change

  const ADMINS = (CFG.admins || []).map(x => String(x).trim().toLowerCase());
  const DOMAIN = CFG.loginDomain || 'profs.flamboyant.app';
  const SCHOOL_FIELDS = ['annee', 'filigrane', 'nbCtrl', 'seuilPct'];
  const ORIG_TABS = TABS.slice();
  const ORIG_EXTRAS = EXTRAS.slice();
  const OLD_LOCAL = (() => { try { return JSON.parse(localStorage.getItem('releve_flamboyant_v1') || 'null'); } catch (e) { return null; } })();
  const IC = {
    profs: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M19 8v6M16 11h6"/>',
    compte: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
    palm: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>'
  };

  let C = null, ME = null, ROLE = null, PROFILE = null, LOCKS = {}, FULL = undefined, USERS = [], subs = [], applying = false;
  let lastPushed = '', pushT = null, syncPending = false, profSel = '', created = null, migrated = false;
  const noteQ = {}; // docId -> {meta, v}

  /* ---------- petites aides ---------- */
  const clone = o => JSON.parse(JSON.stringify(o));
  const typing = () => { const a = document.activeElement; return !!(a && a.closest && a.closest('#main') && /INPUT|SELECT|TEXTAREA/.test(a.tagName)); };
  const isLocked = k => !!LOCKS[String(k)];
  const normLogin = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '.').replace(/[^a-z0-9@._-]/g, '');
  const loginToEmail = s => { const l = normLogin(s); return l.includes('@') ? l : `${l}@${DOMAIN}`; };
  function errMsg(e) {
    const c = (e && (e.code || e.message)) || '';
    if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'Identifiant ou mot de passe incorrect';
    if (/too-many-requests/.test(c)) return 'Trop d’essais : attendez quelques minutes';
    if (/network/.test(c)) return 'Pas de connexion internet';
    if (/email-already-in-use/.test(c)) return 'Cet identifiant est déjà utilisé';
    if (/weak-password/.test(c)) return 'Mot de passe trop court (6 caractères minimum)';
    if (/invalid-email/.test(c)) return 'Identifiant invalide';
    if (/requires-recent-login/.test(c)) return 'Par sécurité, déconnectez-vous puis reconnectez-vous avant de changer le mot de passe';
    if (/permission-denied/.test(c)) return 'Action refusée (droits insuffisants ou contrôle verrouillé)';
    return 'Erreur : ' + c;
  }
  window.ONLINE = { get role() { return ROLE; } };

  /* ---------- styles et écrans ajoutés ---------- */
  const st = document.createElement('style');
  st.textContent = `
#login{position:fixed;inset:0;z-index:95;background:var(--grad);display:grid;place-items:center;padding:20px;color:#fff}
#login .in{width:100%;max-width:360px;background:rgba(255,255,255,.14);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,.3);border-radius:28px;padding:26px 22px;text-align:center}
#login img{width:84px;height:84px;object-fit:contain;border-radius:24px;background:#fff;padding:8px;box-shadow:0 10px 30px rgba(0,0,0,.2)}
#login h2{font-size:26px;font-weight:800;margin:12px 0 0}#login p{margin:4px 0 14px;opacity:.9}
#login label{color:#fff;text-align:left;opacity:.95}#login input{background:rgba(255,255,255,.95);color:#24131a}
#login .btn{width:100%;margin-top:14px;background:#fff;color:#e8336d;justify-content:center}
#login .lerr{min-height:20px;margin-top:10px;font-weight:600;font-size:13px}
#login.wait .form{display:none}#login:not(.wait) .spin{display:none}
.spin{margin:18px auto 6px;width:34px;height:34px;border-radius:50%;border:4px solid rgba(255,255,255,.35);border-top-color:#fff;animation:sp 1s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}
#sync{position:relative;z-index:1;font-size:11px;font-weight:700;padding:5px 10px;border-radius:20px;background:rgba(255,255,255,.22);color:#fff;white-space:nowrap;display:flex;align-items:center;gap:6px}
#sync i{width:8px;height:8px;border-radius:50%;background:#7CF0B4;display:inline-block}#sync.off i{background:#ddd}#sync.pend i{background:#FFD27A;animation:pl 1s infinite}
@keyframes pl{50%{opacity:.3}}
.who{display:flex;align-items:center;gap:12px}.who .av{width:46px;height:46px;border-radius:15px;background:var(--grad);color:#fff;font-weight:800;font-size:18px;display:grid;place-items:center}
.pr{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:var(--fld);margin-top:8px;flex-wrap:wrap}
.pr .nm{flex:1;min-width:150px}.pr .nm b{display:block}.pr .nm small{color:var(--mu)}
.pr.sel{box-shadow:0 0 0 2px var(--ac)}
.tagl{font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;background:var(--grb);color:var(--gr)}.tagl.off{background:var(--rdb);color:var(--rd)}
.asg{margin-top:10px;border-radius:14px;background:var(--fld);padding:10px 12px}.asg h4{margin:0 0 6px;display:flex;align-items:center;gap:8px}
.asg label{display:flex;align-items:center;gap:8px;margin:5px 0;font-weight:500;color:var(--tx);font-size:14px}
.asg .g2{font-size:11.5px;font-weight:800;color:var(--mu);text-transform:uppercase;margin:8px 0 2px}
.cred{margin-top:12px;padding:12px 14px;border-radius:16px;background:var(--grb);border:1px solid var(--gr)}
.cred code{font-size:15px;font-weight:800}
.lockcard{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.lockcard h2{flex:1;margin:0}
.bar2{height:8px;border-radius:5px;background:var(--fld);overflow:hidden;margin-top:6px;width:100%}.bar2 i{display:block;height:100%;background:linear-gradient(90deg,var(--leaf),var(--gr))}
`;
  document.head.appendChild(st);
  const lg = document.createElement('div'); lg.id = 'login'; lg.className = 'wait';
  lg.innerHTML = `<div class="in"><img src="${LOGO0}" alt=""><h2>Flamboyant</h2><p>Relevé de notes en ligne</p><div class="spin"></div>
  <form class="form" onsubmit="event.preventDefault();ONLINE.login()"><label>Identifiant ou e-mail</label><input id="lgId" autocomplete="username" autocapitalize="none">
  <label>Mot de passe</label><input id="lgPw" type="password" autocomplete="current-password"><button class="btn" id="lgBtn">Se connecter</button><div class="lerr" id="lgErr"></div></form></div>`;
  document.body.appendChild(lg);
  const syncEl = document.createElement('span'); syncEl.id = 'sync'; syncEl.innerHTML = '<i></i><span>…</span>';
  document.querySelector('header').insertBefore(syncEl, document.getElementById('themeBtn'));
  // pas de code PIN en ligne : la connexion le remplace
  const lockEl = document.getElementById('lock'); if (lockEl) lockEl.style.display = 'none';

  function setSync(pending) {
    if (pending !== undefined) syncPending = pending;
    const on = navigator.onLine;
    syncEl.className = !on ? 'off' : syncPending ? 'pend' : '';
    syncEl.querySelector('span').textContent = !on ? 'Hors ligne' : syncPending ? 'Envoi…' : 'En ligne';
  }
  addEventListener('online', () => setSync()); addEventListener('offline', () => setSync());

  /* ---------- connexion ---------- */
  ONLINE.login = async function () {
    const id = document.getElementById('lgId').value, pw = document.getElementById('lgPw').value, er = document.getElementById('lgErr');
    if (!id || !pw) { er.textContent = 'Entrez l’identifiant et le mot de passe'; return; }
    er.textContent = ''; document.getElementById('lgBtn').disabled = true;
    try { await C.signIn(loginToEmail(id), pw); }
    catch (e) { er.textContent = errMsg(e); shakeFx(document.getElementById('lgPw')); }
    finally { document.getElementById('lgBtn').disabled = false; }
  };
  ONLINE.logout = function () {
    ask('Se déconnecter de cet appareil ?', async () => { try { await C.signOut(); } catch (e) {} });
  };
  function showLogin(wait) { lg.style.display = 'grid'; lg.classList.toggle('wait', !!wait); if (!wait) setTimeout(() => document.getElementById('lgId').focus(), 100); }
  function hideLogin() { lg.style.transition = 'opacity .35s'; lg.style.opacity = '0'; setTimeout(() => { lg.style.display = 'none'; lg.style.opacity = ''; }, 350); }

  function teardown() {
    subs.forEach(u => { try { u(); } catch (e) {} }); subs = [];
    ME = ROLE = PROFILE = null; FULL = undefined; USERS = []; LOCKS = {};
    S = defState(); try { localStorage.removeItem(KEY); } catch (e) {}
  }

  async function onUser(u) {
    if (!u) { teardown(); showLogin(false); return; }
    ME = u; ROLE = ADMINS.includes(u.email) ? 'admin' : null;
    if (!ROLE) {
      let first = true;
      subs.push(C.watchDoc('users/' + u.uid, d => {
        PROFILE = d;
        if (!d || d.role !== 'prof' || d.active === false) {
          toast('Ce compte n’est pas actif. Contactez la direction.', 'err'); C.signOut(); return;
        }
        ROLE = 'prof';
        if (first) { first = false; startSession(); } else { watchNotes(); applyStruct(); }
      }, e => { toast(errMsg(e), 'err'); C.signOut(); }));
      return;
    }
    startSession();
  }

  function startSession() {
    if (ROLE === 'admin') { TABS.splice(0, TABS.length, ...ORIG_TABS.slice(0, 3), ['profs', 'Profs', IC.profs], ...ORIG_TABS.slice(3)); EXTRAS.splice(0, EXTRAS.length, ...ORIG_EXTRAS); }
    else { TABS.splice(0, TABS.length, ['notes', 'Mes notes', ORIG_TABS.find(t => t[0] === 'notes')[2]], ['imprimer', 'Palmarès', IC.palm], ['compte', 'Compte', IC.compte]); EXTRAS.length = 0; }
    if (!TABS.some(t => t[0] === tab)) tab = ROLE === 'admin' ? 'notes' : 'notes';
    document.getElementById('nav').innerHTML = '';
    subs.push(C.watchDoc('meta/struct', (d, m) => { FULL = d; applyStruct(); setSync(m.pending); }, e => toast(errMsg(e), 'err')));
    watchNotes();
    if (ROLE === 'admin') subs.push(C.watchUsers(l => { USERS = l.filter(x => x.role === 'prof').sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr')); if (tab === 'profs' && !typing()) render(); }, e => toast(errMsg(e), 'err')));
    render(); hideLogin(); setSync();
    toast(`Bienvenue ${ROLE === 'admin' ? '' : (PROFILE.name || '')} ✓`.replace('  ', ' '));
  }

  let notesUnsub = null;
  function watchNotes() {
    if (notesUnsub) { try { notesUnsub(); } catch (e) {} subs = subs.filter(x => x !== notesUnsub); }
    const cls = ROLE === 'admin' ? null : (PROFILE.classes || []);
    notesUnsub = C.watchNotes(cls, (docs, m) => {
      const N = {};
      docs.forEach(d => Object.entries(d.v || {}).forEach(([eid, val]) => { ((((N[d.classId] ??= {})[d.ctrl] ??= {})[eid] ??= {}))[d.unitId] = val; }));
      // garder les frappes locales pas encore envoyées
      Object.values(noteQ).forEach(q => Object.entries(q.v).forEach(([eid, val]) => { ((((N[q.meta.classId] ??= {})[q.meta.ctrl] ??= {})[eid] ??= {}))[q.meta.unitId] = val; }));
      S.notes = N; localSave(); refresh(); setSync(m.pending);
    }, e => toast(errMsg(e), 'err'));
    subs.push(notesUnsub);
  }

  function filterForProf(classes) {
    const A = new Set(PROFILE.assign || []);
    return classes.map(c => {
      const mats = c.matieres.map(m => {
        if (Array.isArray(m.subs) && m.subs.length) { const s = m.subs.filter(x => A.has(c.id + '|' + x.id)); return s.length ? { ...m, subs: s } : null; }
        return A.has(c.id + '|' + m.id) ? m : null;
      }).filter(Boolean);
      return mats.length ? { ...c, matieres: mats } : null;
    }).filter(Boolean);
  }

  function applyStruct() {
    if (FULL === undefined) return;
    applying = true;
    if (FULL) {
      SCHOOL_FIELDS.forEach(f => { if (FULL.school && FULL.school[f] !== undefined) S.school[f] = FULL.school[f]; });
      LOCKS = FULL.locks || {};
      const cls = clone(FULL.classes || []);
      S.classes = ROLE === 'prof' ? filterForProf(cls) : cls;
      lastPushed = structJSON();
    } else if (ROLE === 'prof') { S.classes = []; }
    localSave(); applying = false; refresh();
  }

  function localSave() { applying = true; try { _save(1); } finally { applying = false; } }
  function refresh() {
    if (!ME) return;
    if (typing()) {
      document.querySelectorAll('#main [data-e][data-u]').forEach(el => {
        if (el === document.activeElement) return;
        const v = S.notes?.[el.dataset.cl]?.[el.dataset.k]?.[el.dataset.e]?.[el.dataset.u] ?? '';
        if (el.value !== String(v)) el.value = v;
      });
      pendingRender = true;
    } else render();
  }
  let pendingRender = false;
  document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender && ME && !typing()) { pendingRender = false; render(); } }, 60));

  /* ---------- envoi de la structure (direction) ---------- */
  function structObj() {
    const school = {}; SCHOOL_FIELDS.forEach(f => school[f] = S.school[f] ?? null);
    return clone({ school, classes: S.classes, locks: LOCKS });
  }
  function structJSON() { return JSON.stringify(structObj()); }
  function pushStruct(force) {
    if (ROLE !== 'admin') return Promise.resolve();
    const j = structJSON(); if (!force && j === lastPushed) return Promise.resolve();
    lastPushed = j; setSync(true);
    return C.setDoc('meta/struct', JSON.parse(j), false).catch(e => toast(errMsg(e), 'err'));
  }
  const _save = save;
  save = function (q) { _save(q); if (ROLE === 'admin' && !applying) { clearTimeout(pushT); pushT = setTimeout(() => pushStruct(), 700); } };

  /* ---------- notes ---------- */
  const _setNote = setNote;
  setNote = function (cid, k, eid, mid, inp) {
    if (ROLE !== 'admin' && isLocked(k)) { inp.value = S.notes?.[cid]?.[k]?.[eid]?.[mid] ?? ''; shakeFx(inp); toast('Ce contrôle est verrouillé par la direction', 'err'); return; }
    const before = S.notes?.[cid]?.[k]?.[eid]?.[mid];
    _setNote.apply(this, arguments);
    const after = S.notes?.[cid]?.[k]?.[eid]?.[mid];
    if (after !== undefined && after !== before) queueNote(cid, +k, mid, eid, after);
  };
  function queueNote(cid, k, mid, eid, val) {
    const id = `${cid}_${k}_${mid}`;
    const q = noteQ[id] ??= { meta: { classId: cid, ctrl: k, unitId: mid }, v: {}, t: null };
    q.v[eid] = val; setSync(true);
    clearTimeout(q.t);
    q.t = setTimeout(() => {
      const v = q.v; delete noteQ[id];
      C.setDoc('notes/' + id, { ...q.meta, v, by: ME.uid }, true).catch(e => {
        toast('⚠️ Note non enregistrée : ' + errMsg(e), 'err');
      });
    }, 450);
  }

  ONLINE.toggleLock = function (k) {
    LOCKS = { ...LOCKS, [String(k)]: !isLocked(k) };
    pushStruct(true).then(() => {});
    toast(isLocked(k) ? `${ctrlName(k)} verrouillé ✓` : `${ctrlName(k)} rouvert aux professeurs ✓`);
    render();
  };

  /* ---------- vues modifiées ---------- */
  const _notes = V.notes;
  V.notes = function () {
    if (ROLE === 'prof' && !S.classes.length) return `<div class="card"><h2>Mes notes</h2><p>Aucune classe ne vous est encore attribuée. Contactez la direction.</p></div>`;
    let h = _notes();
    const k = Math.min(Math.max(1, +ui.ctrl || 1), nbC()), L = isLocked(k);
    let top = '';
    if (ROLE === 'admin') top = `<div class="card lockcard"><h2>${L ? '🔒' : '🔓'} ${esc(ctrlName(k))} : ${L ? 'verrouillé' : 'ouvert aux professeurs'}</h2><button class="btn ${L ? 'sec' : 'red'}" onclick="ONLINE.toggleLock(${k})">${L ? 'Rouvrir aux profs' : 'Verrouiller'}</button><p class="muted" style="width:100%">${L ? 'Les professeurs ne peuvent plus modifier les notes de ce contrôle. La direction le peut toujours.' : 'Verrouillez le contrôle quand toutes les notes sont vérifiées, avant d’imprimer les bulletins.'}</p></div>`;
    else if (L) { top = `<div class="warn">🔒 Le ${esc(ctrlName(k))} est verrouillé par la direction : les notes ne peuvent plus être modifiées.</div>`; h = h.replace(/<input inputmode/g, '<input disabled inputmode').replace(/<select data-r/g, '<select disabled data-r'); }
    if (ROLE === 'prof') h = h.replace('Saisie des notes par matière', 'Mes notes');
    return top + h;
  };

  const _imprimer = V.imprimer;
  V.imprimer = function () {
    if (ROLE !== 'prof') return _imprimer();
    ensureSel('pcls'); const c = getC(ui.pcls);
    if (!c) return `<div class="card"><h2>Palmarès vierge</h2><p>Aucune classe ne vous est encore attribuée.</p></div>`;
    return `<div class="card"><h2>Palmarès vierge</h2><p class="muted">La liste de la classe avec les cases des contrôles vides, pour noter sur papier.</p>
    <label>Classe</label>${classSelect('pcls')}<label>Matière</label><select id="pvMat">${opt('all', 'Toutes mes matières (une page chacune)')}${units(c).map(m => opt(m.id, m.nom)).join('')}</select>
    <button class="btn" onclick="pVierge(document.getElementById('pvMat').value)">Palmarès vierge</button></div>`;
  };

  V.compte = function () {
    const nm = ROLE === 'admin' ? 'Direction' : (PROFILE?.name || '');
    const mine = ROLE === 'prof' ? S.classes.map(c => `<div class="pill">${esc(c.nom)} · ${units(c).length} matière(s)</div>`).join('') : '';
    return `<div class="card"><div class="who"><div class="av">${esc((nm || '?').slice(0, 1).toUpperCase())}</div><div><h2 style="margin:0">${esc(nm)}</h2><span class="muted">${esc(ROLE === 'prof' ? (PROFILE?.login || ME.email) : ME.email)} · ${ROLE === 'admin' ? 'Direction' : 'Professeur'}</span></div></div>
    ${mine ? `<label>Mes classes</label>${mine}` : ''}</div>
    <div class="card"><h2>Changer mon mot de passe</h2><label>Nouveau mot de passe</label><input id="np1" type="password" autocomplete="new-password"><label>Répéter</label><input id="np2" type="password" autocomplete="new-password">
    <button class="btn" onclick="ONLINE.changePw()">Changer</button></div>
    <div class="card"><h2>Se déconnecter</h2><p class="muted">À faire sur un appareil qui n’est pas le vôtre.</p><button class="btn red" onclick="ONLINE.logout()">Se déconnecter</button><div id="dlg"></div></div>`;
  };
  ONLINE.changePw = async function () {
    const a = document.getElementById('np1').value, b = document.getElementById('np2').value;
    if (a.length < 6) { shakeFx(document.getElementById('np1')); toast('6 caractères minimum', 'err'); return; }
    if (a !== b) { shakeFx(document.getElementById('np2')); toast('Les deux mots de passe sont différents', 'err'); return; }
    try { await C.changePassword(a); toast('Mot de passe changé ✓'); document.getElementById('np1').value = document.getElementById('np2').value = ''; }
    catch (e) { toast(errMsg(e), 'err'); }
  };

  /* ---------- onglet Profs (direction) ---------- */
  function progressOf(p, k) {
    let tot = 0, done = 0;
    (p.assign || []).forEach(a => { const [cid, unit] = a.split('|'); const c = getC(cid); if (!c) return; c.eleves.forEach(e => { tot++; if (String(S.notes?.[cid]?.[k]?.[e.id]?.[unit] ?? '').trim() !== '') done++; }); });
    return { tot, done };
  }
  V.profs = function () {
    const k = Math.min(Math.max(1, +ui.ctrl || 1), nbC());
    const sel = USERS.find(u => u.uid === profSel);
    const list = USERS.map(p => {
      const g = progressOf(p, k), pct = g.tot ? Math.round(g.done / g.tot * 100) : 0;
      return `<div class="pr ${p.uid === profSel ? 'sel' : ''}"><div class="nm"><b>${esc(p.name)}</b><small>${esc(p.login)} · ${(p.assign || []).length} matière(s)</small><div class="bar2"><i style="width:${pct}%"></i></div><small>${esc(ctrlName(k))} : ${g.done}/${g.tot} notes</small></div>
      <span class="tagl ${p.active === false ? 'off' : ''}">${p.active === false ? 'Désactivé' : 'Actif'}</span>
      <button class="btn sm" onclick="ONLINE.selProf('${p.uid}')">Matières</button>
      <button class="btn sm ${p.active === false ? 'sec' : 'red'}" onclick="ONLINE.toggleProf('${p.uid}')">${p.active === false ? 'Réactiver' : 'Désactiver'}</button></div>`;
    }).join('') || '<p class="muted">Aucun professeur pour l’instant.</p>';
    let asg = '';
    if (sel) {
      const A = new Set(sel.assign || []);
      asg = `<div class="card"><h2>Matières de ${esc(sel.name)}</h2><p class="muted">Cochez les classes et les matières (ou thèmes) que ce professeur saisit.</p>
      ${S.classes.map(c => { const U = units(c), all = U.length && U.every(u => A.has(c.id + '|' + u.id)); return `<div class="asg"><h4><input type="checkbox" style="width:auto" ${all ? 'checked' : ''} onchange="ONLINE.checkClass('${c.id}',this.checked)"> ${esc(c.nom)}</h4>
      ${c.matieres.map(m => hasSub(m) ? `<div class="g2">${esc(blankName(m.nom) || 'Autres')}</div>` + m.subs.map(t => `<label><input type="checkbox" style="width:auto" data-asg="${c.id}|${t.id}" ${A.has(c.id + '|' + t.id) ? 'checked' : ''}> ${esc(t.nom)}</label>`).join('')
        : `<label><input type="checkbox" style="width:auto" data-asg="${c.id}|${m.id}" ${A.has(c.id + '|' + m.id) ? 'checked' : ''}> ${esc(m.nom)}</label>`).join('')}</div>`; }).join('') || '<p>Créez d’abord des classes.</p>'}
      <button class="btn" onclick="ONLINE.saveAssign()">Enregistrer les matières</button> <button class="btn sec" onclick="ONLINE.selProf('')">Fermer</button></div>`;
    }
    const cr = created ? `<div class="cred">✓ Compte créé. À donner à <b>${esc(created.name)}</b> :<br>Identifiant : <code>${esc(created.login)}</code><br>Mot de passe : <code>${esc(created.pw)}</code><br><span class="muted">Le professeur pourra changer son mot de passe dans l’onglet Compte.</span></div>` : '';
    return `<div class="card"><h2>Ajouter un professeur</h2>
    <div class="row"><div><label>Nom complet</label><input id="pfName" placeholder="Jean PIERRE"></div><div><label>Identifiant de connexion</label><input id="pfLogin" placeholder="jpierre" autocapitalize="none"></div></div>
    <label>Mot de passe de départ (6 caractères minimum)</label><input id="pfPw" placeholder="ex. flam2026">
    <button class="btn" id="pfBtn" onclick="ONLINE.createProf()">Créer le compte</button>${cr}</div>
    ${asg}
    <div class="card"><h2>Professeurs (${USERS.length})</h2><p class="muted">Avancement du <select style="width:auto;display:inline-block;padding:4px 30px 4px 10px" onchange="ui.ctrl=+this.value;saveUI();render()">${CL().map(i => opt(i, ctrlName(i), k)).join('')}</select></p>${list}</div>`;
  };
  ONLINE.selProf = uid => { profSel = uid; created = null; render(); if (uid) setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 50); };
  ONLINE.checkClass = (cid, on) => document.querySelectorAll(`[data-asg^="${cid}|"]`).forEach(x => x.checked = on);
  ONLINE.saveAssign = async function () {
    const assign = [...document.querySelectorAll('[data-asg]:checked')].map(x => x.dataset.asg);
    const classes = [...new Set(assign.map(a => a.split('|')[0]))];
    try { await C.setDoc('users/' + profSel, { assign, classes }, true); toast('Matières enregistrées ✓'); profSel = ''; render(); }
    catch (e) { toast(errMsg(e), 'err'); }
  };
  ONLINE.toggleProf = async function (uid) {
    const p = USERS.find(u => u.uid === uid); if (!p) return;
    try { await C.setDoc('users/' + uid, { active: p.active === false }, true); toast(p.active === false ? 'Compte réactivé ✓' : 'Compte désactivé ✓'); }
    catch (e) { toast(errMsg(e), 'err'); }
  };
  ONLINE.createProf = async function () {
    const name = document.getElementById('pfName').value.trim(), login = normLogin(document.getElementById('pfLogin').value), pw = document.getElementById('pfPw').value.trim();
    if (!name) { shakeFx(document.getElementById('pfName')); toast('Entrez le nom du professeur', 'err'); return; }
    if (login.length < 3) { shakeFx(document.getElementById('pfLogin')); toast('Identifiant trop court', 'err'); return; }
    if (pw.length < 6) { shakeFx(document.getElementById('pfPw')); toast('Mot de passe : 6 caractères minimum', 'err'); return; }
    if (USERS.some(u => u.login === login)) { shakeFx(document.getElementById('pfLogin')); toast('Cet identifiant est déjà utilisé', 'err'); return; }
    const btn = document.getElementById('pfBtn'); btn.disabled = true; btn.textContent = 'Création…';
    try {
      const email = loginToEmail(login);
      const uid = await C.createUser(email, pw);
      await C.setDoc('users/' + uid, { name, login, email, role: 'prof', active: true, assign: [], classes: [] }, false);
      created = { name, login, pw }; profSel = uid; toast('Compte créé ✓'); render();
    } catch (e) { toast(errMsg(e), 'err'); btn.disabled = false; btn.textContent = 'Créer le compte'; }
  };

  /* ---------- onglet Données (direction en ligne) ---------- */
  const _sauv = V.sauvegarde;
  V.sauvegarde = function () {
    if (ROLE !== 'admin') return _sauv();
    const local = OLD_LOCAL && OLD_LOCAL.classes && OLD_LOCAL.classes.length && !migrated;
    return `<div class="card"><h2>Données en ligne</h2><p>Les classes, élèves et notes sont enregistrés en ligne et partagés en direct avec les professeurs. Chaque appareil garde une copie pour travailler sans internet.</p></div>
    ${local ? `<div class="card"><h2>Envoyer les données de cet appareil</h2><p class="muted">Cet appareil contient ${OLD_LOCAL.classes.length} classe(s) saisie(s) avant la version en ligne. ${FULL ? '<b>Attention : elles remplaceront les classes déjà en ligne.</b>' : ''}</p><button class="btn" onclick="ONLINE.migrate()">Envoyer en ligne</button></div>` : ''}
    <div class="card"><h2>Copie de sécurité</h2><p class="muted">Un fichier avec toutes les classes, élèves et notes, à garder en lieu sûr.</p><button class="btn" onclick="exportJSON()">Télécharger une copie</button>
    <label>Restaurer une copie (.json) — remplace les données en ligne</label><input type="file" accept=".json,application/json" onchange="ONLINE.importFile(this)"></div>
    <div class="card"><h2>Nouvelle année</h2><p class="muted">Efface toutes les notes en ligne (professeurs compris). Les classes, matières, élèves et comptes restent.</p><button class="btn red" onclick="ask('Effacer toutes les notes en ligne ? Cette action est définitive.',ONLINE.clearNotes)">Effacer les notes</button></div>
    <div class="card"><h2>Compte de la direction</h2><p class="muted">${esc(ME.email)}</p><button class="btn sec" onclick="go('compte')">Changer mon mot de passe</button> <button class="btn red" onclick="ONLINE.logout()">Se déconnecter</button><div id="dlg"></div></div>`;
  };
  async function pushAll(data) {
    const s = defState(); const d = { ...s, ...data, school: { ...s.school, ...(data.school || {}) } };
    SCHOOL_FIELDS.forEach(f => S.school[f] = d.school[f]); S.classes = clone(d.classes || []);
    const items = [{ path: 'meta/struct', data: structObj() }];
    Object.entries(d.notes || {}).forEach(([cid, byK]) => Object.entries(byK || {}).forEach(([k, byE]) => {
      const byU = {};
      Object.entries(byE || {}).forEach(([eid, o]) => Object.entries(o || {}).forEach(([u, val]) => { (byU[u] ??= {})[eid] = String(val); }));
      Object.entries(byU).forEach(([u, v]) => items.push({ path: `notes/${cid}_${k}_${u}`, data: { classId: cid, ctrl: +k, unitId: u, v, by: ME.uid } }));
    }));
    setSync(true);
    await C.batchSet(items);
    lastPushed = structJSON();
    return items.length - 1;
  }
  ONLINE.migrate = function () {
    ask('Envoyer en ligne les classes, élèves et notes de cet appareil ?', async () => {
      try { const n = await pushAll(OLD_LOCAL); migrated = true; toast(`Données envoyées ✓ (${n} feuilles de notes)`); render(); }
      catch (e) { toast(errMsg(e), 'err'); }
    });
  };
  ONLINE.importFile = function (inp) {
    const f = inp.files[0]; if (!f) return; const rd = new FileReader();
    rd.onload = () => { let d; try { d = JSON.parse(rd.result); if (!d.classes) throw 0; } catch (e) { toast('⚠️ Fichier invalide'); return; }
      ask('Remplacer les classes, élèves et notes en ligne par cette copie ?', async () => {
        try { await C.deleteAllNotes(); const n = await pushAll(d); toast(`Copie restaurée ✓ (${n} feuilles de notes)`); render(); } catch (e) { toast(errMsg(e), 'err'); } }); };
    rd.readAsText(f);
  };
  ONLINE.clearNotes = async function () {
    try { const n = await C.deleteAllNotes(); toast(`${n} feuille(s) de notes effacée(s) ✓`); } catch (e) { toast(errMsg(e), 'err'); }
  };

  /* ---------- démarrage ---------- */
  function start() {
    C = window.FakeCloud || window.CloudFirebase;
    try { C.init(CFG.firebase); } catch (e) { document.getElementById('lgErr').textContent = 'Configuration en ligne invalide'; showLogin(false); return; }
    C.onAuth(onUser);
  }
  showLogin(true);
  if (window.FakeCloud) start();
  else { const sc = document.createElement('script'); sc.src = 'cloud-firebase.js'; sc.onload = start; sc.onerror = () => { lg.classList.remove('wait'); document.getElementById('lgErr').textContent = 'Impossible de charger le module en ligne. Vérifiez internet.'; }; document.head.appendChild(sc); }
})();
