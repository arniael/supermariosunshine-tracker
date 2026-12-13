(() => {
	'use strict';
	const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
	const BLOCKS = [0, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5];

	const rawModules = v => {
		let r = (16 * v + 128) * v + 64;
		if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
		return r;
	};

	const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
	{ let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
	const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
	function generator(deg) {
		let r = [1];
		for (let i = 0; i < deg; i++) {
			const n = new Array(r.length + 1).fill(0);
			for (let j = 0; j < r.length; j++) { n[j] ^= r[j]; n[j + 1] ^= mul(r[j], EXP[i]); }
			r = n;
		}
		return r;
	}
	function remainder(data, gen) {
		const deg = gen.length - 1, res = new Array(deg).fill(0);
		for (const b of data) {
			const f = b ^ res.shift(); res.push(0);
			for (let i = 0; i < deg; i++) res[i] ^= mul(gen[i + 1], f);
		}
		return res;
	}

	function codewords(text) {
		const bytes = [...new TextEncoder().encode(text)];
		let ver = 1, cap = 0, ccBits = 8;
		for (; ver <= 10; ver++) {
			cap = Math.floor(rawModules(ver) / 8) - ECC[ver] * BLOCKS[ver];
			ccBits = ver < 10 ? 8 : 16;
			if (Math.ceil((4 + ccBits + 8 * bytes.length) / 8) <= cap) break;
		}
		if (ver > 10) throw new RangeError('QR: texte trop long');
		const bits = [];
		const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
		push(4, 4); push(bytes.length, ccBits); bytes.forEach(b => push(b, 8));
		push(0, Math.min(4, cap * 8 - bits.length));
		while (bits.length % 8) bits.push(0);
		for (let pad = 0xec; bits.length < cap * 8; pad ^= 0xec ^ 0x11) push(pad, 8);
		const data = [];
		for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

		const nb = BLOCKS[ver], eb = ECC[ver], raw = Math.floor(rawModules(ver) / 8);
		const numShort = nb - (raw % nb), shortLen = Math.floor(raw / nb), gen = generator(eb);
		const blocks = []; let k = 0;
		for (let i = 0; i < nb; i++) {
			const len = shortLen - eb + (i < numShort ? 0 : 1);
			const d = data.slice(k, k + len); k += len;
			const e = remainder(d, gen);
			if (i < numShort) d.push(0);
			blocks.push(d.concat(e));
		}
		const out = [];
		for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - eb || j >= numShort) out.push(b[i]); });
		return { ver, out };
	}

	function matrix(text) {
		const { ver, out } = codewords(text);
		const size = ver * 4 + 17;
		const mod = Array.from({ length: size }, () => new Array(size).fill(false));
		const fn = Array.from({ length: size }, () => new Array(size).fill(false));
		const setFn = (x, y, dark) => { if (x >= 0 && y >= 0 && x < size && y < size) { mod[y][x] = dark; fn[y][x] = true; } };

		for (let i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
		for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
			for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
				const d = Math.max(Math.abs(dx), Math.abs(dy));
				setFn(cx + dx, cy + dy, d !== 2 && d !== 4);
			}
		if (ver > 1) {
			const n = Math.floor(ver / 7) + 2, step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2, pos = [6];
			for (let p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
			pos.forEach((cy, i) => pos.forEach((cx, j) => {
				if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
				for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
			}));
		}
		const formatBits = mask => {
			const data = (0 << 3) | mask;
			let rem = data;
			for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
			const bits = ((data << 10) | rem) ^ 0x5412, bit = i => ((bits >>> i) & 1) !== 0;
			for (let i = 0; i <= 5; i++) setFn(8, i, bit(i));
			setFn(8, 7, bit(6)); setFn(8, 8, bit(7)); setFn(7, 8, bit(8));
			for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(i));
			for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(i));
			for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(i));
			setFn(8, size - 8, true);
		};
		formatBits(0);
		if (ver >= 7) {
			let rem = ver;
			for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
			const bits = (ver << 12) | rem;
			for (let i = 0; i < 18; i++) {
				const c = ((bits >>> i) & 1) !== 0, a = size - 11 + (i % 3), b = Math.floor(i / 3);
				setFn(a, b, c); setFn(b, a, c);
			}
		}
		let bi = 0;
		for (let right = size - 1; right >= 1; right -= 2) {
			if (right === 6) right = 5;
			for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
				const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
				if (!fn[y][x] && bi < out.length * 8) { mod[y][x] = ((out[bi >>> 3] >>> (7 - (bi & 7))) & 1) !== 0; bi++; }
			}
		}
		const MASKS = [
			(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
			(x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
			(x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
		];
		const applyMask = m => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[m](x, y)) mod[y][x] = !mod[y][x]; };
		const penalty = () => {
			let p = 0, dark = 0;
			const lines = [];
			for (let y = 0; y < size; y++) { lines.push(mod[y].map(Number).join('')); }
			for (let x = 0; x < size; x++) { let s = ''; for (let y = 0; y < size; y++) s += +mod[y][x]; lines.push(s); }
			for (const s of lines) {
				for (const m of s.matchAll(/0{5,}|1{5,}/g)) p += 3 + (m[0].length - 5);
				for (const re of [/10111010000/y, /00001011101/y]) for (let i = 0; i < s.length; i++) { re.lastIndex = i; if (re.test(s)) p += 40; }
			}
			for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
				if (mod[y][x]) dark++;
				if (x < size - 1 && y < size - 1 && mod[y][x] === mod[y][x + 1] && mod[y][x] === mod[y + 1][x] && mod[y][x] === mod[y + 1][x + 1]) p += 3;
			}
			return p + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
		};
		let best = 0, bestP = Infinity;
		for (let m = 0; m < 8; m++) {
			applyMask(m); formatBits(m);
			const p = penalty();
			if (p < bestP) { bestP = p; best = m; }
			applyMask(m);
		}
		applyMask(best); formatBits(best);
		return mod;
	}

	function svg(text, { border = 4 } = {}) {
		const m = matrix(text), n = m.length, d = [];
		m.forEach((row, y) => row.forEach((on, x) => { if (on) d.push(`M${x + border} ${y + border}h1v1h-1z`); }));
		const s = n + border * 2;
		return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges" role="img">` +
			`<rect width="${s}" height="${s}" fill="#fff"/><path d="${d.join('')}" fill="#000"/></svg>`;
	}

	window.QR = { svg, matrix };
})();
