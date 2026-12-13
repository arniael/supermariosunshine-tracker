(() => {
	'use strict';

	const APP_VERSION = '2.5';
	const IMG_EXT = 'jpg';
	const IMG_CACHE = 'sst-images-v1';
	const LANGS = ['fr', 'en'];
	const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	const $ = (sel, root = document) => root.querySelector(sel);
	const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
	const pad2 = n => String(n).padStart(2, '0');
	const stripTags = s => String(s || '').replace(/<[^>]*>/g, ' ');
	const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
	const imgUrl = p => (IMG_EXT === 'jpg' ? p : p.replace(/\.jpg$/i, '.' + IMG_EXT));
	const scrollBehavior = () => (reduceMotion ? 'auto' : 'smooth');
	const parseJSON = (s, fallback) => { try { const v = JSON.parse(s); return v ?? fallback; } catch (e) { return fallback; } };

	const store = {
		get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
		set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
	};

	function detectLang() {
		const fromUrl = new URLSearchParams(location.search).get('lang');
		if (LANGS.includes(fromUrl)) { store.set('sstLang', fromUrl); return fromUrl; }
		const saved = store.get('sstLang');
		if (LANGS.includes(saved)) return saved;
		const prefs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || 'fr'];
		return prefs.some(l => /^fr/i.test(l)) ? 'fr' : 'en';
	}
	const LANG = detectLang();
	const DICT = (window.I18N && window.I18N[LANG]) || {};
	const FALLBACK = (window.I18N && window.I18N.fr) || {};

	function t(key, vars) {
		let s = DICT[key] ?? FALLBACK[key] ?? key;
		if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v);
		return s;
	}

	const zoneNameOf = zone => (LANG === 'en' && EN.zones[zone.folder]) || zone.zoneName;
	const descOf = it => (LANG === 'en' && EN.items[it.id]) || it.description;
	function tipOf(zone, idx, frText) {
		if (LANG !== 'en' || !frText) return frText || '';
		const list = EN.maps[zone.folder];
		return (list && list[idx]) || frText;
	}
	function episodeOf(s) {
		if (LANG !== 'en') return s;
		return s.replace(/\bTous\b/g, 'All').replace(/\bsauf le\b/g, 'except').replace(/\bsauf\b/g, 'except')
			.replace(/\bavec\b/g, 'with').replace(/ et /g, ' and ').replace(/ à /g, ' to ').replace(/ ou /g, ' or ');
	}


	const GAME = window.SST_DATA || { blueCoins: [], shines: [] };
	const EN = window.SST_EN || { zones: {}, maps: {}, items: {} };

	function applyStaticI18n() {
		document.documentElement.lang = LANG;
		document.title = t('title');
		for (const el of $$('[data-i18n]')) el.textContent = t(el.dataset.i18n);
		for (const el of $$('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
		for (const el of $$('[data-i18n-attr]')) {
			for (const pair of el.dataset.i18nAttr.split(',')) {
				const [attr, key] = pair.split(':');
				el.setAttribute(attr.trim(), t(key.trim()));
			}
		}
		$('#viewer-check').textContent = t('markFound');
		$$('[data-lang-choice]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.langChoice === LANG)));
	}
	applyStaticI18n();

	$$('[data-lang-choice]').forEach(b => b.addEventListener('click', () => {
		if (b.dataset.langChoice === LANG) return;
		store.set('sstLang', b.dataset.langChoice);
		location.href = location.href.split('#')[0].replace(/([?&])lang=[^&]*&?/, '$1').replace(/[?&]$/, '');
	}));

	function h(tag, attrs, ...kids) {
		const n = document.createElement(tag);
		for (const [k, v] of Object.entries(attrs || {})) {
			if (v == null || v === false) continue;
			if (k === 'class') n.className = v;
			else if (k === 'html') n.innerHTML = v;
			else if (k === 'text') n.textContent = v;
			else if (k === 'dataset') Object.assign(n.dataset, v);
			else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
			else n.setAttribute(k, v === true ? '' : v);
		}
		for (const kid of kids.flat()) if (kid != null) n.append(kid);
		return n;
	}

	let warnedStorage = false;

	const KINDS = {
		blue: {
			name: 'blue', key: 'blueCoinsSave', oneKey: 'coinOne', prefix: 'coin',
			panelId: 'blue-tab', barId: 'blue-progress-bar', wrapId: 'blue-bar-wrap', textId: 'blue-progress-text',
			zonesData: GAME.blueCoins || [],
			itemsOf: z => z.coins,
			imagePath: (z, it) => `images/${z.folder}/${it.image || it.id + '.jpg'}`
		},
		shine: {
			name: 'shine', key: 'shinesSave', oneKey: 'shineOne', prefix: 'shine',
			panelId: 'shine-tab', barId: 'shine-progress-bar', wrapId: 'shine-bar-wrap', textId: 'shine-progress-text',
			zonesData: GAME.shines || [],
			itemsOf: z => z.shines,
			imagePath: (z, it) => `images/shines/${it.image || (it.id.includes('s_bluecoins') ? 's_bluecoins.jpg' : it.id + '.jpg')}`
		}
	};

	function loadSet(k) {
		const arr = parseJSON(store.get(k.key), []);
		return new Set(Array.isArray(arr) ? arr.filter(x => typeof x === 'string') : []);
	}

	for (const k of Object.values(KINDS)) {
		k.panel = $('#' + k.panelId);
		k.zoneRefs = [];
		k.refs = new Map();
		k.known = new Set();
		k.total = 0;
		k.count = 0;
		k.zonesData.forEach(z => k.itemsOf(z).forEach(it => { k.known.add(it.id); k.total++; }));
		k.set = loadSet(k);
		$('#' + k.wrapId).setAttribute('aria-valuemax', String(k.total));
	}

	function save(k) {
		if (!k.known.size) return;
		const ok = store.set(k.key, JSON.stringify([...k.set]));
		store.set('sstSaveVersion', '2');
		if (!ok && !warnedStorage) {
			warnedStorage = true;
			toast(t('storageWarn'), { timeout: 9000 });
		}
	}

	const knownCount = (k, ids) => ids.filter(id => k.known.has(id)).length;
	const isSaveEmpty = () => Object.values(KINDS).every(k => knownCount(k, [...k.set]) === 0);

	const ui = Object.assign({ tab: 'blue', filter: 'all', open: {} }, parseJSON(store.get('sstUi'), {}));
	if (!KINDS[ui.tab]) ui.tab = 'blue';
	if (!['all', 'todo', 'done'].includes(ui.filter)) ui.filter = 'all';
	if (!ui.open || typeof ui.open !== 'object') ui.open = {};
	const saveUi = () => store.set('sstUi', JSON.stringify({ tab: ui.tab, filter: ui.filter, open: ui.open }));

	let searchQuery = '';
	let exclusive = true;

	const toastEl = $('#toast'), toastMsg = $('#toast-msg'), toastBtn = $('#toast-action');
	let toastTimer = 0;
	function hideToast() { toastEl.hidden = true; }
	function toast(msg, { action, onAction, timeout = 3500 } = {}) {
		clearTimeout(toastTimer);
		toastMsg.textContent = msg;
		toastBtn.hidden = !action;
		toastBtn.textContent = action || '';
		toastBtn.onclick = () => { hideToast(); if (onAction) onAction(); };
		toastEl.hidden = false;
		toastTimer = setTimeout(hideToast, timeout);
	}

	const dlg = $('#dialog');
	function openModal(d) { if (!d.open) d.showModal(); }
	function showDialog({ title, html, confirmText = t('ok'), cancelText = null, danger = false, onConfirm, extraText = null, extraDanger = false, onExtra }) {
		if (dlg.open) dlg.close();
		$('#dialog-title').textContent = title;
		$('#dialog-message').innerHTML = html;
		const ok = $('#dialog-confirm-btn'), cancel = $('#dialog-cancel-btn');
		ok.textContent = confirmText;
		ok.classList.toggle('danger', danger);
		cancel.hidden = !cancelText;
		cancel.textContent = cancelText || '';
		const extra = $('#dialog-extra-btn');
		extra.hidden = !extraText;
		extra.textContent = extraText || '';
		extra.classList.toggle('danger', extraDanger);
		extra.onclick = () => { dlg.close(); if (onExtra) onExtra(); };
		ok.onclick = () => { dlg.close(); if (onConfirm) onConfirm(); };
		cancel.onclick = () => dlg.close();
		openModal(dlg);
		$('#dialog-message').closest('.dialog-content').scrollTop = 0;
	}.
	for (const d of $$('dialog.dialog')) d.addEventListener('click', e => { if (e.target === d) d.close(); });

	function renderItem(k, z, it, idx, quickEls) {
		const num = pad2(idx + 1);
		const numLabel = t('num', { n: num });
		const src = imgUrl(k.imagePath(z.zone, it));
		const epRaw = it.episode ? episodeOf(String(it.episode)) : '';
		const episode = epRaw ? t('episodeLabel', { ep: epRaw }) : '';
		const desc = descOf(it);
		const inputId = `cb-${it.id}`;

		const img = h('img', {
			src, loading: 'lazy', decoding: 'async', width: '1280', height: '720',
			alt: `${t(k.oneKey)} ${numLabel} – ${z.name}`
		});
		const media = h('button', { type: 'button', class: 'item-media', 'data-missing': t('noImage'), 'aria-label': t('enlargeImage', { n: num }) },
			img, h('span', { class: 'item-num', text: numLabel }));
		img.addEventListener('error', () => media.classList.add('is-missing'));

		const input = h('input', { type: 'checkbox', id: inputId, class: 'check' });
		const main = h('label', { class: 'item-main', for: inputId },
			(episode || it.recommended)
				? h('span', { class: 'item-meta' },
					episode ? h('span', { class: 'pill', text: episode }) : null,
					it.recommended ? h('span', { class: 'pill pill-star', text: t('recommended') }) : null)
				: null,
			h('span', { class: 'item-desc', html: desc }));

		const el = h('article', { class: 'item', id: `${k.prefix}-${it.id}` }, media, main, input);

		const quick = h('button', { type: 'button', class: 'quick-btn', text: num });
		quickEls.push(quick);

		const ref = {
			id: it.id, data: it, desc, num, src, el, input, quick, media, zoneRef: z,
			search: norm(`${num} ${episode} ${stripTags(desc)}`)
		};
		input.addEventListener('change', () => setCollected(k, it.id, input.checked, { toast: true }));
		media.addEventListener('click', () => { if (!media.classList.contains('is-missing')) openViewerFromZone(k, z, it.id); });
		quick.addEventListener('click', () => jumpTo(k, it.id));
		return ref;
	}

	function renderZone(k, zone) {
		const items = k.itemsOf(zone);
		const name = zoneNameOf(zone);
		const z = { zone, name, folder: zone.folder, itemRefs: [], mapUrls: [], userInitiated: false };

		z.countEl = h('span', { class: 'zone-count', text: `0 / ${items.length}` });
		z.badge = h('span', { class: 'zone-done', text: t('zoneDone'), hidden: true });
		z.fill = h('div', { class: 'bar-fill' + (k.name === 'shine' ? ' sun' : '') });
		z.bar = h('div', {
			class: 'bar', role: 'progressbar', 'aria-label': name,
			'aria-valuemin': '0', 'aria-valuemax': String(items.length), 'aria-valuenow': '0'
		}, z.fill);

		const summary = h('summary', { class: 'zone-head' },
			h('span', { class: 'zone-title' }, h('span', { class: 'zone-name', text: name }), z.badge),
			z.countEl,
			h('span', { class: 'chev', 'aria-hidden': 'true' }),
			z.bar);
		z.el = h('details', { class: 'zone', id: `zone-${k.name}-${zone.folder}` }, summary);

		const body = h('div', { class: 'zone-body' });

		const maps = zone.maps || (zone.mapImage ? [{ image: zone.mapImage, description: zone.mapText || '' }] : []);
		if (maps.length) {
			const mapList = maps.map((m, i) => {
				const src = imgUrl(`images/${zone.folder}/${m.image}`);
				z.mapUrls.push(src);
				return { src, title: t('mapTitle', { zone: name }), desc: tipOf(zone, i, m.description || '') };
			});
			const gallery = h('div', { class: 'zone-maps' });
			mapList.forEach((m, i) => {
				gallery.append(h('figure', { class: 'map' },
					m.desc ? h('p', { class: 'tip', html: '💡 ' + m.desc }) : null,
					h('button', { type: 'button', class: 'map-btn', 'aria-label': t('enlargeMap', { zone: name }), onclick: () => openViewer(mapList, i) },
						h('img', { src: m.src, alt: t('mapAlt', { zone: name }), loading: 'lazy', decoding: 'async', width: '1600', height: '900' }))));
			});
			body.append(gallery);
		}

		const quickEls = [];
		const itemEls = [];
		items.forEach((it, idx) => {
			const ref = renderItem(k, z, it, idx, quickEls);
			z.itemRefs.push(ref);
			k.refs.set(it.id, ref);
			itemEls.push(ref.el);
		});

		body.append(
			h('h3', { class: 'sub-title', text: t('quickAccess') }),
			h('div', { class: 'quick', role: 'group', 'aria-label': t('quickAccess') }, quickEls),
			h('div', { class: 'zone-actions' },
				h('button', { type: 'button', class: 'link-btn', text: t('checkAll'), onclick: () => bulk(k, z, true) }),
				h('button', { type: 'button', class: 'link-btn', text: t('uncheckAll'), onclick: () => bulk(k, z, false) })),
			h('div', { class: 'items' }, itemEls));
		z.el.append(body);

		summary.addEventListener('click', () => { z.userInitiated = true; });
		z.el.addEventListener('toggle', () => onZoneToggle(k, z));
		return z;
	}

	function onZoneToggle(k, z) {
		if (z.el.open) {
			if (exclusive) k.zoneRefs.forEach(o => { if (o !== z && o.el.open) o.el.open = false; });
			ui.open[k.name] = z.folder;
			saveUi();
			if (z.userInitiated) {
				z.userInitiated = false;
				requestAnimationFrame(() => z.el.scrollIntoView({ block: 'start', behavior: scrollBehavior() }));
			}
		} else {
			z.userInitiated = false;
			if (ui.open[k.name] === z.folder) { ui.open[k.name] = null; saveUi(); }
		}
	}

	function renderAll() {
		for (const k of Object.values(KINDS)) {
			k.zonesData.forEach(zone => {
				const z = renderZone(k, zone);
				k.zoneRefs.push(z);
				k.panel.append(z.el);
			});
			k.empty = h('p', { class: 'empty', hidden: true });
			k.panel.append(k.empty);
		}
	}

	function refreshCounts(k) {
		let total = 0;
		for (const z of k.zoneRefs) {
			let c = 0;
			for (const r of z.itemRefs) {
				const done = k.set.has(r.id);
				if (done) c++;
				r.quick.classList.toggle('is-done', done);
				r.quick.setAttribute('aria-label', t('quickAria', { n: r.num, state: done ? t('stateFound') : t('stateTodo') }));
			}
			const n = z.itemRefs.length;
			z.countEl.textContent = `${c} / ${n}`;
			z.fill.style.width = `${n ? (c / n) * 100 : 0}%`;
			z.bar.setAttribute('aria-valuenow', String(c));
			z.badge.hidden = !(n > 0 && c === n);
			z.el.classList.toggle('is-complete', n > 0 && c === n);
			total += c;
		}
		k.count = total;
		$('#' + k.barId).style.width = `${k.total ? (total / k.total) * 100 : 0}%`;
		$('#' + k.textId).textContent = `${total} / ${k.total}`;
		$('#' + k.wrapId).setAttribute('aria-valuenow', String(total));
	}

	function syncItems(k) {
		for (const z of k.zoneRefs) for (const r of z.itemRefs) {
			const done = k.set.has(r.id);
			r.input.checked = done;
			r.el.classList.toggle('is-done', done);
		}
	}

	function renderState() {
		for (const k of Object.values(KINDS)) { syncItems(k); refreshCounts(k); }
		applyFilters();
	}

	function setCollected(k, id, value, opts = {}) {
		const ref = k.refs.get(id);
		if (!ref) return;
		const had = k.set.has(id);
		if (value === had) return;
		if (value) k.set.add(id); else k.set.delete(id);
		save(k);
		markDirty();
		ref.input.checked = value;
		ref.el.classList.toggle('is-done', value);
		refreshCounts(k);
		if (viewer.open && viewer.list[viewer.i] && viewer.list[viewer.i].id === id) updateViewerCheck();
		if (opts.toast) {
			if (value && navigator.vibrate) navigator.vibrate(15);
			toast(t(value ? 'toastFound' : 'toastUnfound', { zone: ref.zoneRef.name, n: ref.num }), {
				action: t('undo'), timeout: 4000,
				onAction: () => setCollected(k, id, had)
			});
		}
	}

	function bulk(k, z, value) {
		const before = new Set(k.set);
		const ids = z.itemRefs.map(r => r.id);
		if (ids.every(id => k.set.has(id) === value)) { toast(t(value ? 'allAlready' : 'noneChecked')); return; }
		ids.forEach(id => { if (value) k.set.add(id); else k.set.delete(id); });
		save(k);
		markDirty(ids.length);
		syncItems(k); refreshCounts(k);
		toast(t(value ? 'bulkChecked' : 'bulkUnchecked', { zone: z.name }), {
			action: t('undo'), timeout: 6000,
			onAction: () => { k.set = before; save(k); syncItems(k); refreshCounts(k); }
		});
	}

	function applyFilters() {
		const tokens = norm(searchQuery.trim()).split(/\s+/).filter(Boolean);
		const searching = tokens.length > 0;
		for (const k of Object.values(KINDS)) {
			for (const z of k.zoneRefs) {
				let visible = 0;
				for (const r of z.itemRefs) {
					const done = k.set.has(r.id);
					const okFilter = ui.filter === 'all' || (ui.filter === 'done' ? done : !done);
					const okSearch = tokens.every(tok => r.search.includes(tok));
					r.el.hidden = !(okFilter && okSearch);
					if (!r.el.hidden) visible++;
				}
				z.visible = visible;
				z.el.hidden = (ui.filter !== 'all' || searching) && visible === 0;
				if (searching && visible > 0) z.el.open = true;
			}
		}
		updateEmpty();
	}

	function updateEmpty() {
		const k = KINDS[ui.tab];
		const none = k.zoneRefs.every(z => z.el.hidden);
		k.empty.hidden = !none;
		if (none) k.empty.textContent = (ui.filter === 'todo' && !searchQuery.trim()) ? t('allFound') : t('noResult');
	}

	function setFilter(f) {
		ui.filter = f;
		$$('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.filter === f)));
		saveUi();
		applyFilters();
	}

	function onSearch(value) {
		const wasSearching = !!searchQuery.trim();
		searchQuery = value;
		const nowSearching = !!value.trim();
		if (nowSearching) exclusive = false;
		if (!nowSearching && wasSearching) {
			exclusive = true;
			for (const k of Object.values(KINDS)) {
				const keep = k.zoneRefs.find(z => z.folder === ui.open[k.name]) || null;
				k.zoneRefs.forEach(z => { if (z !== keep && z.el.open) z.el.open = false; });
			}
		}
		applyFilters();
	}

	function showTab(name, { scrollTop = false } = {}) {
		ui.tab = name;
		for (const k of Object.values(KINDS)) {
			const active = k.name === name;
			k.panel.hidden = !active;
			const btn = $('#tab-' + k.name);
			btn.setAttribute('aria-selected', String(active));
			btn.tabIndex = active ? 0 : -1;
		}
		saveUi();
		updateEmpty();
		if (scrollTop) window.scrollTo({ top: 0, behavior: 'auto' });
	}

	function openZone(z) {
		if (z.el.hidden) z.el.hidden = false;
		z.el.open = true;
	}

	function flash(el) {
		el.classList.remove('flash');
		void el.offsetWidth;
		el.classList.add('flash');
		setTimeout(() => el.classList.remove('flash'), 3200);
	}

	function jumpTo(k, id, { updateHash = true } = {}) {
		const ref = k.refs.get(id);
		if (!ref) return false;
		showTab(k.name);
		ref.el.hidden = false;
		openZone(ref.zoneRef);
		requestAnimationFrame(() => {
			ref.el.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
			flash(ref.el);
		});
		if (updateHash) { try { history.replaceState(null, '', '#' + ref.el.id); } catch (e) { /* file:// */ } }
		return true;
	}

	function goNext() {
		const k = KINDS[ui.tab];
		const visibleUndone = z => z.itemRefs.filter(r => !r.el.hidden && !k.set.has(r.id));
		const openZ = k.zoneRefs.find(z => z.el.open && !z.el.hidden);
		let pool = openZ ? visibleUndone(openZ) : [];
		if (!pool.length) pool = k.zoneRefs.filter(z => !z.el.hidden).flatMap(visibleUndone);
		if (!pool.length) { toast(t('allFound')); return; }
		const limit = window.scrollY + 120;
		const below = pool.find(r => r.el.offsetParent !== null && r.el.getBoundingClientRect().top + window.scrollY > limit);
		jumpTo(k, (below || pool[0]).id);
	}

	function handleHash() {
		let hash = location.hash || '';
		try { hash = decodeURIComponent(hash); } catch (e) { return; }
		const m = /^#(coin|shine)-(.+)$/.exec(hash);
		if (!m) return;
		const k = Object.values(KINDS).find(x => x.prefix === m[1]);
		if (k) jumpTo(k, m[2], { updateHash: false });
	}

	const viewerEl = $('#viewer'), viewerStage = $('#viewer-stage'), viewerImg = $('#viewer-img');
	const viewer = { open: false, list: [], i: 0, lastId: null, kind: null };

	function toViewerItem(k, r) {
		return { src: r.src, title: `${r.zoneRef.name} · ${t('num', { n: r.num })}`, desc: r.desc, id: r.id, kind: k };
	}
	function openViewerFromZone(k, z, id) {
		const refs = z.itemRefs.filter(r => !r.el.hidden);
		const list = refs.map(r => toViewerItem(k, r));
		openViewer(list, Math.max(0, list.findIndex(x => x.id === id)));
	}
	function openViewer(list, i) {
		viewer.list = list; viewer.i = i; viewer.lastId = null;
		openModal(viewerEl);
		viewer.open = true;
		renderViewer();
	}
	function renderViewer() {
		const it = viewer.list[viewer.i];
		if (!it) return;
		viewerStage.classList.remove('zoomed');
		viewerImg.src = it.src;
		viewerImg.alt = it.title;
		viewerStage.scrollTo(0, 0);
		$('#viewer-count').textContent = `${viewer.i + 1} / ${viewer.list.length}`;
		$('#viewer-title').textContent = it.title;
		$('#viewer-desc').innerHTML = it.desc || '';
		$('#viewer-prev').disabled = viewer.i === 0;
		$('#viewer-next').disabled = viewer.i === viewer.list.length - 1;
		viewer.lastId = it.id || null;
		updateViewerCheck();
		[viewer.i - 1, viewer.i + 1].forEach(j => { if (viewer.list[j]) new Image().src = viewer.list[j].src; });
	}
	function updateViewerCheck() {
		const it = viewer.list[viewer.i];
		const btn = $('#viewer-check');
		if (!it || !it.id) { btn.hidden = true; return; }
		const done = it.kind.set.has(it.id);
		btn.hidden = false;
		btn.setAttribute('aria-pressed', String(done));
		btn.textContent = done ? t('foundBtn') : t('markFound');
	}
	function viewerGo(delta) {
		const j = viewer.i + delta;
		if (j < 0 || j >= viewer.list.length) return;
		viewer.i = j;
		renderViewer();
	}
	function toggleZoom() {
		const zoomed = viewerStage.classList.toggle('zoomed');
		if (zoomed) {
			viewerStage.scrollLeft = (viewerStage.scrollWidth - viewerStage.clientWidth) / 2;
			viewerStage.scrollTop = (viewerStage.scrollHeight - viewerStage.clientHeight) / 2;
		}
	}

	$('#viewer-close').addEventListener('click', () => viewerEl.close());
	$('#viewer-prev').addEventListener('click', () => viewerGo(-1));
	$('#viewer-next').addEventListener('click', () => viewerGo(1));
	viewerImg.addEventListener('click', toggleZoom);
	$('#viewer-check').addEventListener('click', () => {
		const it = viewer.list[viewer.i];
		if (it && it.id) setCollected(it.kind, it.id, !it.kind.set.has(it.id));
	});
	viewerEl.addEventListener('keydown', e => {
		if (e.key === 'ArrowLeft') viewerGo(-1);
		else if (e.key === 'ArrowRight') viewerGo(1);
	});
	viewerEl.addEventListener('close', () => {
		viewer.open = false;
		viewerImg.removeAttribute('src');
		if (viewer.lastId) {
			const k = viewer.list[viewer.i] && viewer.list[viewer.i].kind;
			const ref = k && k.refs.get(viewer.lastId);
			if (ref && !ref.el.hidden) ref.el.scrollIntoView({ block: 'center', behavior: 'auto' });
		}
	});
	let touchStart = null;
	viewerStage.addEventListener('touchstart', e => {
		touchStart = (e.touches.length === 1 && !viewerStage.classList.contains('zoomed'))
			? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
	}, { passive: true });
	viewerStage.addEventListener('touchend', e => {
		if (!touchStart) return;
		const tc = e.changedTouches[0];
		const dx = tc.clientX - touchStart.x, dy = tc.clientY - touchStart.y;
		touchStart = null;
		if (Math.abs(dx) > 50 && Math.abs(dy) < 60) viewerGo(dx < 0 ? 1 : -1);
	}, { passive: true });

	function normalizeSave(obj) {
		if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
		const clean = x => String(x).trim().replace(/[^A-Za-z0-9_-]+$/, '');
		const pick = a => (Array.isArray(a) ? a.filter(x => typeof x === 'string' && x.length <= 64).map(clean).filter(Boolean).slice(0, 2000) : null);
		const blue = pick(obj.blueCoins), shine = pick(obj.shines);
		return (blue || shine) ? { blue, shine } : null;
	}

	function applySave(payload, mode) {
		const stats = { ignored: 0 };
		for (const k of Object.values(KINDS)) {
			const arr = payload[k.name];
			if (!arr) continue;
			k.set = mode === 'merge' ? new Set([...k.set, ...arr]) : new Set(arr);
			save(k);
			stats.ignored += arr.length - knownCount(k, arr);
		}
		markDirty();
		renderState();
		return stats;
	}

	const CODE_VERSION = 1;
	const ORDER = Object.values(KINDS).flatMap(k => k.zonesData.flatMap(z => k.itemsOf(z).map(it => [k.name, it.id])));
	const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
	const checksum = bytes => bytes.reduce((a, b, i) => (a + b * (i + 1)) & 255, 0);

	function encodeCode() {
		const n = Math.ceil(ORDER.length / 8), bytes = new Uint8Array(n + 2);
		bytes[0] = CODE_VERSION;
		ORDER.forEach(([kind, id], i) => { if (KINDS[kind].set.has(id)) bytes[1 + (i >> 3)] |= 1 << (i & 7); });
		bytes[n + 1] = checksum(bytes.subarray(0, n + 1));
		return b64(bytes);
	}
	function decodeCode(code) {
		let bytes;
		try { bytes = unb64(String(code).trim()); } catch (e) { return null; }
		if (bytes.length < 3 || bytes[0] !== CODE_VERSION || bytes[bytes.length - 1] !== checksum(bytes.subarray(0, bytes.length - 1))) return null;
		const payload = { blue: [], shine: [] };
		ORDER.forEach(([kind, id], i) => {
			const at = 1 + (i >> 3);
			if (at < bytes.length - 1 && (bytes[at] >> (i & 7)) & 1) payload[kind].push(id);
		});
		return payload;
	}

	function unpackIds(str) {
		const ids = [];
		for (const part of String(str || '').slice(0, 20000).split(',')) {
			const dot = part.lastIndexOf('.');
			if (dot < 0) { if (/^[A-Za-z0-9_-]{1,64}$/.test(part)) ids.push(part); continue; }
			const prefix = part.slice(0, dot), hex = part.slice(dot + 1);
			if (!/^[A-Za-z0-9_-]{1,48}$/.test(prefix) || !/^[0-9a-f]{1,25}$/.test(hex)) continue;
			const mask = BigInt('0x' + hex);
			for (let n = 0; n < 100; n++) if ((mask >> BigInt(n)) & 1n) ids.push(prefix + pad2(n));
		}
		return ids;
	}
	function legacyPayload(p) {
		try {
			if (p.has('save')) return normalizeSave(JSON.parse(atob(p.get('save').replace(/ /g, '+'))));
			return { blue: p.has('b') ? unpackIds(p.get('b')) : null, shine: p.has('s') ? unpackIds(p.get('s')) : null };
		} catch (e) { return null; }
	}

	function parseShared(text) {
		text = String(text || '').trim();
		const m = /[#?&]c=([A-Za-z0-9_-]+)/.exec(text);
		if (m) return decodeCode(m[1]);
		const q = text.includes('?') ? text.slice(text.indexOf('?') + 1).split('#')[0] : '';
		const p = new URLSearchParams(q);
		if (p.has('b') || p.has('s') || p.has('save')) return legacyPayload(p);
		return /^[A-Za-z0-9_-]{20,}$/.test(text) ? decodeCode(text) : null;
	}

	const buildShareUrl = () => `${location.href.split(/[?#]/)[0]}#c=${encodeCode()}`;

	function askImport(payload) {
		const run = mode => {
			const stats = applySave(payload, mode);
			let html = `<p>${t('importResult', { b: KINDS.blue.count, s: KINDS.shine.count })}</p>`;
			if (stats.ignored) html += `<p>${t('sumIgnored', { n: stats.ignored }).trim()}</p>`;
			showDialog({ title: t('successTitle'), html });
		};
		if (isSaveEmpty()) { run('replace'); return; }
		const inc = k => new Set((payload[k.name] || []).filter(id => k.known.has(id)));
		const added = k => [...inc(k)].filter(id => !k.set.has(id)).length;
		showDialog({
			title: t('importTitle'),
			html: t('importBody', {
				inB: inc(KINDS.blue).size, inS: inc(KINDS.shine).size, curB: KINDS.blue.count, curS: KINDS.shine.count,
				addB: added(KINDS.blue), addS: added(KINDS.shine)
			}),
			confirmText: t('merge'), cancelText: t('cancel'),
			extraText: t('replace'), extraDanger: true,
			onConfirm: () => run('merge'), onExtra: () => run('replace')
		});
	}

	function handleIncomingLink() {
		const legacy = /[?&](b|s|save)=/.test(location.search), modern = /^#c=/.test(location.hash);
		if (!legacy && !modern) return false;
		const payload = parseShared(location.href);
		try { history.replaceState(null, '', location.pathname); } catch (e) { /* file:// */ }
		if (!payload) showDialog({ title: t('errorTitle'), html: `<p>${t('linkInvalid')}</p>` });
		else askImport(payload);
		return true;
	}

	const DAY = 864e5;
	const BK = { last: +store.get('sstBackup') || 0, dirty: +store.get('sstDirty') || 0 };
	const backupDue = () => !isSaveEmpty() && BK.dirty >= 10 && (!BK.last || Date.now() - BK.last > 3 * DAY);
	function backupStatus() {
		if (isSaveEmpty()) return t('backupEmpty');
		if (!BK.last) return t('backupNever');
		const days = Math.max(0, Math.floor((Date.now() - BK.last) / DAY));
		let when;
		try { when = new Intl.RelativeTimeFormat(LANG, { numeric: 'auto' }).format(-days, 'day'); } catch (e) { when = `${days} d`; }
		return t('backupLast', { when }) + (BK.dirty ? t('backupDirty', { n: BK.dirty }) : '');
	}
	function updateBackupUi() {
		const s = backupStatus();
		$('#menu-backup-status').textContent = s;
		$('#backup-status').textContent = s;
		$('#menu-btn').classList.toggle('has-dot', backupDue());
	}
	function markDirty(n = 1) { BK.dirty += n; store.set('sstDirty', String(BK.dirty)); updateBackupUi(); }
	function markBackedUp() { BK.last = Date.now(); BK.dirty = 0; store.set('sstBackup', String(BK.last)); store.set('sstDirty', '0'); updateBackupUi(); }
	function maybeRemind() {
		if (!backupDue() || document.querySelector('dialog[open]')) return;
		if (Date.now() - (+store.get('sstRemind') || 0) < DAY) return;
		store.set('sstRemind', String(Date.now()));
		toast(t('backupRemind'), { action: t('backupNow'), timeout: 10000, onAction: () => openProgress('save') });
	}

	const menu = $('#menu'), progress = $('#progress');
	function setPTab(tab) {
		$$('[data-ptab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.ptab === tab)));
		$('#ppanel-save').hidden = tab !== 'save';
		$('#ppanel-restore').hidden = tab !== 'restore';
	}
	function openProgress(tab = 'save') {
		menu.close();
		setPTab(tab);
		const url = buildShareUrl();
		$('#share-url').value = url;
		try { $('#qr').innerHTML = QR.svg(url); $('#qr-box').hidden = false; } catch (e) { $('#qr-box').hidden = true; }
		$('#restore-error').hidden = true;
		updateBackupUi();
		openModal(progress);
	}
	function flashBtn(btn, text) {
		const html = btn.innerHTML;
		btn.textContent = text;
		setTimeout(() => { btn.innerHTML = html; }, 2200);
	}

	$$('[data-ptab]').forEach(b => b.addEventListener('click', () => setPTab(b.dataset.ptab)));
	$('#progress-close').addEventListener('click', () => progress.close());
	$('#progress-btn').addEventListener('click', () => openProgress('save'));

	$('#copy-link-btn').addEventListener('click', async e => {
		const btn = e.currentTarget;
		try {
			await navigator.clipboard.writeText($('#share-url').value);
			markBackedUp();
			flashBtn(btn, t('copied'));
		} catch (err) {
			$('#share-url').focus(); $('#share-url').select();
			flashBtn(btn, t('copyManual'));
		}
	});
	$('#share-url').addEventListener('focus', e => e.target.select());
	if (navigator.share) {
		const btn = $('#share-native-btn');
		btn.hidden = false;
		btn.addEventListener('click', () => {
			navigator.share({ title: t('title'), text: t('shareText'), url: $('#share-url').value }).then(markBackedUp).catch(() => { /* annulé */ });
		});
	}

	$('#download-btn').addEventListener('click', e => {
		const data = {
			app: 'sunshine-tracker', version: 2, appVersion: APP_VERSION, exportedAt: new Date().toISOString(),
			blueCoins: [...KINDS.blue.set], shines: [...KINDS.shine.set]
		};
		const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = h('a', { href: url, download: `sunshinetracker_save_${new Date().toISOString().slice(0, 10)}.json` });
		document.body.append(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		markBackedUp();
		flashBtn(e.currentTarget, t('exported'));
	});

	$('#restore-btn').addEventListener('click', () => {
		const input = $('#restore-input'), payload = parseShared(input.value);
		if (!payload) { $('#restore-error').textContent = t('linkInvalid'); $('#restore-error').hidden = false; input.focus(); return; }
		input.value = '';
		progress.close();
		askImport(payload);
	});
	$('#restore-input').addEventListener('input', () => { $('#restore-error').hidden = true; });
	$('#restore-input').addEventListener('keydown', e => { if (e.key === 'Enter') $('#restore-btn').click(); });

	$('#import-file').addEventListener('change', e => {
		const file = e.target.files[0];
		e.target.value = '';
		if (!file) return;
		const fail = msg => { $('#restore-error').textContent = t(msg); $('#restore-error').hidden = false; };
		if (file.size > 2 * 1024 * 1024) { fail('fileTooBig'); return; }
		const reader = new FileReader();
		reader.onload = () => {
			const payload = normalizeSave(parseJSON(reader.result, null));
			if (!payload) { fail('fileInvalid'); return; }
			progress.close();
			askImport(payload);
		};
		reader.onerror = () => fail('fileUnreadable');
		reader.readAsText(file);
	});

	$('#menu-btn').addEventListener('click', () => { updateBackupUi(); openModal(menu); });
	$('#menu-close').addEventListener('click', () => menu.close());
	$('#version-label').textContent = `Super Mario Sunshine Tracker · v${APP_VERSION}`;

	const closeMenuThen = fn => () => { menu.close(); fn(); };
	$('#help-btn').addEventListener('click', () => showDialog({ title: t('helpTitle'), html: t('helpHtml') }));
	$('#about-btn').addEventListener('click', closeMenuThen(() => showDialog({ title: t('aboutTitle'), html: t('aboutHtml') })));
	$('#reset-btn').addEventListener('click', closeMenuThen(() => showDialog({
		title: t('resetTitle'),
		html: t('resetBody'),
		confirmText: t('resetConfirm'), cancelText: t('cancel'), danger: true,
		onConfirm: () => {
			const before = { blue: new Set(KINDS.blue.set), shine: new Set(KINDS.shine.set) };
			for (const k of Object.values(KINDS)) { k.set = new Set(); save(k); }
			renderState();
			updateBackupUi();
			toast(t('resetDone'), {
				action: t('undo'), timeout: 8000,
				onAction: () => { for (const k of Object.values(KINDS)) { k.set = before[k.name]; save(k); } renderState(); updateBackupUi(); }
			});
		}
	})));

	function applyTheme(th) {
		const root = document.documentElement;
		if (th === 'light' || th === 'dark') root.setAttribute('data-theme', th); else root.removeAttribute('data-theme');
		$$('[data-theme-choice]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === th)));
	}
	const savedTheme = store.get('sstTheme');
	applyTheme(savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'auto');
	$$('[data-theme-choice]').forEach(b => b.addEventListener('click', () => {
		store.set('sstTheme', b.dataset.themeChoice);
		applyTheme(b.dataset.themeChoice);
	}));

	let wakeLock = null;
	async function setWake(on) {
		try {
			if (on) {
				wakeLock = await navigator.wakeLock.request('screen');
				wakeLock.addEventListener('release', () => { wakeLock = null; });
			} else if (wakeLock) {
				await wakeLock.release();
				wakeLock = null;
			}
			return true;
		} catch (e) { return false; }
	}
	if ('wakeLock' in navigator) {
		const row = $('#wake-row'), toggle = $('#wake-toggle');
		row.hidden = false;
		toggle.checked = store.get('sstWake') === '1';
		if (toggle.checked) setWake(true);
		toggle.addEventListener('change', async () => {
			store.set('sstWake', toggle.checked ? '1' : '0');
			const ok = await setWake(toggle.checked);
			if (!ok && toggle.checked) { toggle.checked = false; store.set('sstWake', '0'); toast(t('wakeFail')); }
		});
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible' && toggle.checked && !wakeLock) setWake(true);
		});
	}

	let offlineBusy = false;
	const allImageUrls = () => new Set(Object.values(KINDS).flatMap(k => k.zoneRefs.flatMap(z => z.itemRefs.map(r => r.src).concat(z.mapUrls))));
	async function downloadOffline() {
		if (offlineBusy) return;
		const list = [...allImageUrls()].map(u => new URL(u, location.href).href);
		const btn = $('#offline-btn');
		offlineBusy = true;
		btn.disabled = true;
		let done = 0, failed = 0;
		try {
			const cache = await caches.open(IMG_CACHE);
			const queue = list.slice();
			const worker = async () => {
				while (queue.length) {
					const url = queue.shift();
					try { if (!(await cache.match(url))) await cache.add(url); } catch (e) { failed++; }
					done++;
					btn.textContent = `${done} / ${list.length}`;
				}
			};
			await Promise.all([worker(), worker(), worker(), worker()]);
			toast(failed ? t('offlinePartial', { ok: list.length - failed, fail: failed }) : t('offlineDone'), { timeout: 6000 });
		} catch (e) {
			toast(t('offlineError'));
		}
		btn.textContent = t('download');
		btn.disabled = false;
		offlineBusy = false;
	}
	if ('serviceWorker' in navigator && 'caches' in window && /^https?:$/.test(location.protocol)) {
		$('#offline-row').hidden = false;
		$('#offline-btn').addEventListener('click', () => {
			showDialog({
				title: t('offlineTitle'),
				html: t('offlineBody', { n: allImageUrls().size }),
				confirmText: t('download'), cancelText: t('cancel'), onConfirm: downloadOffline
			});
		});
	}

	$$('.tab-btn').forEach(btn => {
		btn.addEventListener('click', () => { showTab(btn.dataset.target, { scrollTop: true }); applyFilters(); });
		btn.addEventListener('keydown', e => {
			if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
			const next = ui.tab === 'blue' ? 'shine' : 'blue';
			showTab(next);
			$('#tab-' + next).focus();
		});
	});
	$$('.chip').forEach(c => c.addEventListener('click', () => setFilter(c.dataset.filter)));
	let searchTimer = 0;
	const searchInput = $('#search');
	searchInput.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => onSearch(searchInput.value), 120); });
	searchInput.addEventListener('keydown', e => { if (e.key === 'Escape' && searchInput.value) { searchInput.value = ''; onSearch(''); } });
	$('#next-btn').addEventListener('click', goNext);
	window.addEventListener('hashchange', () => { if (/^#c=/.test(location.hash)) handleIncomingLink(); else handleHash(); });

	window.addEventListener('storage', e => {
		const k = Object.values(KINDS).find(x => x.key === e.key);
		if (!k) return;
		k.set = loadSet(k);
		syncItems(k); refreshCounts(k);
	});

	renderAll();
	for (const k of Object.values(KINDS)) { syncItems(k); refreshCounts(k); }
	$$('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.filter === ui.filter)));
	showTab(ui.tab);
	for (const k of Object.values(KINDS)) {
		const last = k.zoneRefs.find(z => z.folder === ui.open[k.name]);
		if (last) last.el.open = true;
	}
	applyFilters();

	const hadLink = handleIncomingLink();
	if (location.hash) handleHash();
	updateBackupUi();
	setTimeout(maybeRemind, 1500);
	document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') maybeRemind(); });

	if (!hadLink && isSaveEmpty() && !store.get('tutorialSeen')) {
		store.set('tutorialSeen', 'true');
		showDialog({ title: t('helpTitle'), html: t('helpHtml') });
	}

	if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
		navigator.serviceWorker.register('sw.js').catch(() => { /* hors-ligne indisponible, sans gravité */ });
	}
})();
