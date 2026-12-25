// Smart math: the answer to what's typed before an "=", for the editor to
// offer (views/editor/math-ghost.js). Handles
//   numbers   2+2   7*(3-1)   2^10   10/4   15%   5!   1,000*3   2×3÷4   −1
//   functions sqrt(81)  √81  cbrt  abs  sin cos tan asin acos atan (radians, or 30°)
//             ln  log (base 10)  log2  exp  round  floor  ceil  min(…)  max(…)
//   constants pi  π  e
//   algebra   (x+x)(2x-x)  →  2x²     (x+1)^2  →  x² + 2x + 1     6xy/3  →  2xy
// Letters are variables only when written against a number, bracket or
// operator ("2x", "x(y+1)"), never as whole words, so "I paid 2+2" finds 2+2.

const FUNCS = {
	sqrt: Math.sqrt,
	cbrt: Math.cbrt,
	abs: Math.abs,
	sin: Math.sin,
	cos: Math.cos,
	tan: Math.tan,
	asin: Math.asin,
	acos: Math.acos,
	atan: Math.atan,
	ln: Math.log,
	log: Math.log10,
	log2: Math.log2,
	exp: Math.exp,
	round: Math.round,
	floor: Math.floor,
	ceil: Math.ceil,
	min: Math.min,
	max: Math.max,
};
const CONSTS = { pi: Math.PI, π: Math.PI, e: Math.E };

const SUPER = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
const FROM_SUPER = Object.fromEntries([...Object.entries(SUPER).map(([d, s]) => [s, d]), ["⁺", "+"], ["⁻", "-"]]);
// One letter, maybe lowered digits after it: x, y, x₁, a₁₂.
const VARIABLE = /\p{L}[₀-₉]*/gu;

class MathError extends Error {}
const fail = (why = "not math") => {
	throw new MathError(why);
};

// ── Tokens ────────────────────────────────────────────────────────────────

function tokenize(src) {
	const s = src
		.replace(/[−–]/g, "-")
		.replace(/[×·]/g, "*")
		.replace(/÷/g, "/")
		.replace(/\*\*/g, "^")
		// Raised digits are a power: x² → x^2, x¹⁰ → x^(10), x⁻¹ → x^(-1).
		.replace(/[⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => `^(${[...m].map((d) => FROM_SUPER[d]).join("")})`);
	const out = [];
	let i = 0;
	let space = false;
	while (i < s.length) {
		const c = s[i];
		if (/\s/.test(c)) {
			space = true;
			i++;
			continue;
		}
		const num = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|^\.\d+/.exec(s.slice(i));
		if (num) {
			out.push({ t: "num", v: Number(num[0].replace(/,/g, "")), space });
			i += num[0].length;
		} else if (/[\p{L}π]/u.test(c)) {
			// Lowered digits stay with their letter: x₁ is one variable.
			const word = /^[\p{L}π][\p{L}\d₀-₉]*/u.exec(s.slice(i))[0];
			const prev = out[out.length - 1];
			// Letters written right after a number or bracket are variables ("6xy").
			const glued = !space && !!prev && (prev.t === "num" || prev.t === ")");
			out.push({ t: "word", v: word, space, glued });
			i += word.length;
		} else if ("+-*/^()%!,°√".includes(c)) {
			out.push({ t: c, space });
			i++;
		} else fail("odd character");
		space = false;
	}
	return out;
}

// ── Polynomials ───────────────────────────────────────────────────────────
// A value is a Map from a monomial ("" for a plain number, "x:2,y:1" for x²y)
// to its coefficient. A plain number is { "" → n }.

const num = (n) => new Map(n === 0 ? [] : [["", n]]);
const variable = (v) => new Map([[`${v}:1`, 1]]);
const isConst = (p) => p.size === 0 || (p.size === 1 && p.has(""));
const constOf = (p) => (p.size === 0 ? 0 : p.get(""));

function powers(key) {
	const m = new Map();
	if (key) for (const part of key.split(",")) {
		const [v, e] = part.split(":");
		m.set(v, Number(e));
	}
	return m;
}
function keyOf(m) {
	return [...m]
		.filter(([, e]) => e !== 0)
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([v, e]) => `${v}:${e}`)
		.join(",");
}
function addTerm(p, key, c) {
	const next = (p.get(key) || 0) + c;
	if (Math.abs(next) < 1e-12) p.delete(key);
	else p.set(key, next);
}
function add(a, b, sign = 1) {
	const out = new Map(a);
	for (const [k, c] of b) addTerm(out, k, sign * c);
	return out;
}
function mul(a, b) {
	const out = new Map();
	for (const [ka, ca] of a) {
		for (const [kb, cb] of b) {
			const m = powers(ka);
			for (const [v, e] of powers(kb)) m.set(v, (m.get(v) || 0) + e);
			addTerm(out, keyOf(m), ca * cb);
		}
	}
	return out;
}
function div(a, b) {
	if (isConst(b)) {
		const d = constOf(b);
		if (d === 0) fail("divide by zero");
		return new Map([...a].map(([k, c]) => [k, c / d]));
	}
	// By one term (6xy / 3x): each term must still have whole powers.
	if (b.size !== 1) fail("can't divide");
	const [[kb, cb]] = b;
	const out = new Map();
	for (const [ka, ca] of a) {
		const m = powers(ka);
		for (const [v, e] of powers(kb)) {
			const left = (m.get(v) || 0) - e;
			if (left < 0) fail("can't divide");
			m.set(v, left);
		}
		addTerm(out, keyOf(m), ca / cb);
	}
	return out;
}
function pow(a, b) {
	if (!isConst(b)) fail("variable power");
	const e = constOf(b);
	if (isConst(a)) return num(Math.pow(constOf(a), e));
	if (!Number.isInteger(e) || e < 0 || e > 12) fail("power too odd");
	let out = num(1);
	for (let i = 0; i < e; i++) out = mul(out, a);
	return out;
}
function factorial(p) {
	const n = constOf(p);
	if (!isConst(p) || !Number.isInteger(n) || n < 0 || n > 170) fail("bad factorial");
	let r = 1;
	for (let i = 2; i <= n; i++) r *= i;
	return num(r);
}

// ── Parser (precedence climbing) ──────────────────────────────────────────
//   expr   = term (("+"|"-") term)*
//   term   = group (("*"|"/") group)*
//   group  = unary (implicit power)*     2x, 3(x+1): "6xy/3x" divides by 3x
//   unary  = ("-"|"+") unary | power
//   power  = postfix ("^" unary)?
//   postfix= atom ("!"|"%"|"°")*

function parse(tokens) {
	let i = 0;
	let ops = 0; // operators and functions seen: "5" alone isn't a sum to answer
	const peek = () => tokens[i];
	const next = () => tokens[i++];
	const expect = (t) => (peek() && peek().t === t ? next() : fail(`expected ${t}`));

	function expr() {
		let v = term();
		while (peek() && (peek().t === "+" || peek().t === "-")) {
			const op = next().t;
			ops++;
			v = add(v, term(), op === "+" ? 1 : -1);
		}
		return v;
	}
	// A number, letter or bracket right against the last thing multiplies it:
	// 2x, 2(x+1), (a)(b), x(y). A space in between doesn't ("pay 5").
	const startsAtom = (tok) => tok && !tok.space && (tok.t === "num" || tok.t === "word" || tok.t === "(" || tok.t === "√");
	function term() {
		let v = group();
		while (peek() && (peek().t === "*" || peek().t === "/")) {
			const op = next().t;
			ops++;
			v = op === "*" ? mul(v, group()) : div(v, group());
		}
		return v;
	}
	function group() {
		let v = unary();
		while (startsAtom(peek())) {
			if (peek().t === "num" && tokens[i - 1].t === "num") fail("two numbers");
			ops++;
			v = mul(v, power());
		}
		return v;
	}
	function unary() {
		const tok = peek();
		if (tok && (tok.t === "-" || tok.t === "+")) {
			next();
			const v = unary();
			return tok.t === "-" ? mul(num(-1), v) : v;
		}
		return power();
	}
	function power() {
		const base = postfix();
		if (peek() && peek().t === "^") {
			next();
			ops++;
			return pow(base, unary());
		}
		return base;
	}
	function postfix() {
		let v = atom();
		for (;;) {
			const tok = peek();
			if (tok && tok.t === "!") {
				next();
				ops++;
				v = factorial(v);
			} else if (tok && tok.t === "%") {
				next();
				ops++;
				v = div(v, num(100));
			} else if (tok && tok.t === "°") {
				next();
				v = mul(v, num(Math.PI / 180));
			} else return v;
		}
	}
	function call(fn) {
		ops++;
		if (peek() && peek().t === "(") {
			next();
			const args = [expr()];
			while (peek() && peek().t === ",") {
				next();
				args.push(expr());
			}
			expect(")");
			if (!args.every(isConst)) fail("function of a variable");
			return num(fn(...args.map(constOf)));
		}
		// sqrt 81, √81: one value straight after
		const arg = postfix();
		if (!isConst(arg)) fail("function of a variable");
		return num(fn(constOf(arg)));
	}
	function atom() {
		const tok = next();
		if (!tok) fail("ends early");
		if (tok.t === "num") return num(tok.v);
		if (tok.t === "√") return call(Math.sqrt);
		if (tok.t === "(") {
			const v = expr();
			expect(")");
			return v;
		}
		if (tok.t === "word") {
			const w = tok.v.toLowerCase();
			if (FUNCS[w]) return call(FUNCS[w]);
			if (w in CONSTS) return num(CONSTS[w]);
			// A single letter is a variable, and so is each letter of "xy" in "6xy";
			// a whole word on its own isn't math.
			if (/^\p{L}[₀-₉]*$/u.test(tok.v)) return variable(tok.v);
			if (tok.glued && /^(?:\p{L}[₀-₉]*)+$/u.test(tok.v)) return tok.v.match(VARIABLE).reduce((acc, v) => mul(acc, variable(v)), num(1));
			fail("a word");
		}
		return fail("unexpected");
	}

	const v = expr();
	if (i < tokens.length) fail("left over");
	return { value: v, ops };
}

// ── Writing the answer ────────────────────────────────────────────────────

const superscript = (n) => String(n).replace(/\d/g, (d) => SUPER[d]);

/** 12 significant digits at most, no float noise: 0.1+0.2 → 0.3. */
export function formatNumber(n) {
	if (!Number.isFinite(n)) fail("not a number");
	if (Object.is(n, -0) || Math.abs(n) < 1e-12) return "0";
	const abs = Math.abs(n);
	if (abs >= 1e15 || abs < 1e-6) return n.toExponential(6).replace(/\.?0+e/, "e").replace("e+", "e");
	return String(Number(n.toPrecision(12)));
}

function degree(key) {
	let d = 0;
	for (const e of powers(key).values()) d += e;
	return d;
}

function formatPoly(p) {
	if (isConst(p)) return formatNumber(constOf(p));
	const terms = [...p].sort(([a], [b]) => degree(b) - degree(a) || (a < b ? -1 : 1));
	return terms
		.map(([key, c], idx) => {
			const vars = [...powers(key)].map(([v, e]) => (e === 1 ? v : `${v}${superscript(e)}`)).join("");
			const size = Math.abs(c);
			const coef = vars && Math.abs(size - 1) < 1e-12 ? "" : formatNumber(size);
			const sign = c < 0 ? (idx === 0 ? "-" : " - ") : idx === 0 ? "" : " + ";
			return `${sign}${coef}${vars}`;
		})
		.join("");
}

// ── Finding the sum in a line ─────────────────────────────────────────────

/** The answer to `text` as typed (no "="), or null when it isn't a sum worth answering. */
export function evaluate(text) {
	try {
		const tokens = tokenize(text);
		if (!tokens.length) return null;
		const { value, ops } = parse(tokens);
		if (!ops) return null;
		const answer = formatPoly(value);
		// Nothing worked out ("2x" is still "2x"): no answer to offer.
		return answer.replace(/\s/g, "") === text.replace(/\s/g, "") ? null : answer;
	} catch (_) {
		return null;
	}
}

const LONGEST = 200; // characters before the "=" looked through for a sum

/**
 * The answer for a line that ends in "=": the sum is the longest stretch
 * before the "=" that's math, so words in front of it are left out
 * ("Lunch 12+8.5=" → "20.5"), and so are sums answered earlier on the line
 * ("2+2=4 and 3+3=" → "6"). Null when there's nothing to answer.
 */
export function answerFor(line) {
	const m = /^(.*?)\s*=\s*$/s.exec(line);
	if (!m) return null;
	const from = Math.max(0, m[1].length - LONGEST, m[1].search(/[^=<>]*$/));
	const before = m[1].slice(from);
	const ending = line.slice(m[1].length).trimEnd();
	// Try from each word start, longest first. What touches an earlier sign, or was
	// cut in two, isn't a start.
	const starts = from ? [] : [0];
	for (let i = 1; i < before.length; i++) if (/\s/.test(before[i - 1]) && !/\s/.test(before[i])) starts.push(i);
	for (const s of starts) {
		const sum = before.slice(s);
		const answer = evaluate(sum);
		// Written tight ("x(x²+6)=") gets a tight answer ("x³+6x").
		if (answer != null) return /\s/.test((sum + ending).trim()) ? answer : answer.replace(/\s/g, "");
	}
	return null;
}
