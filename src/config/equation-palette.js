// What the equation pop-up offers (views/editor/math-popup.js), from the
// "Equation Features" card: symbols to type in as they are, and structures
// that go in as LaTeX with the cursor left where the first part is written.
// In a structure, "‸" marks where the cursor goes and each empty {} is a part
// to fill in (Tab jumps to the next one).

const chars = (s) => s.trim().split(/\s+/);

// A currency sign is not math: "$" would start math mode, and most of the others
// have no math glyph. They go in as text (a few have their own command).
const CURRENCY_TEX = { $: "\\$", "£": "\\pounds", "¥": "\\yen" };

/** What a symbol button puts in the LaTeX box: the character itself, or the LaTeX that draws it right. */
export function symbolTex(group, char) {
	if (group !== "Currency") return char;
	return CURRENCY_TEX[char] || `\\text{${char}}`;
}

/** Characters, in groups with a title each. KaTeX reads them as they are. */
export const SYMBOL_GROUPS = [
	{
		name: "Basic math",
		sections: [{ chars: chars("± ∞ = ≠ ~ × ÷ ! ∝ < ≪ > ≫ ≤ ≥ ∓ ≅ ≈ ≡ ∀ ∂ √ ∛ ∜ ∪ ∩ ∅ % ° Δ ∇ ∃ ∄ ∈ ∋ ← ↑ → ↓ ↔ ∴ + − ¬ α β γ δ ε ϵ θ ϑ μ π ρ σ τ φ ω ∗ · ⋮ ⋯ ⋰ ⋱ ℵ ℶ ■") }],
	},
	{
		name: "Greek letters",
		sections: [
			{ title: "Lowercase", chars: chars("α β γ δ ε ϵ ζ η θ ϑ ι κ λ μ ν ξ ο π ϖ ρ ϱ σ ς τ υ φ ϕ χ ψ ω") },
			{ title: "Uppercase", chars: chars("Α Β Γ Δ Ε Ζ Η Θ Ι Κ Λ Μ Ν Ξ Ο Π Ρ Σ Τ Υ Φ Χ Ψ Ω") },
		],
	},
	{
		name: "Letter-like",
		sections: [{ chars: chars("∀ ℂ ∂ ð Ɛ Ⅎ ℱ ℌ ℋ ℏ ı ȷ ĸ Ⅼ ℓ ℕ ℘ ℚ ℛ ℜ ℝ ℬ ℯ Ǝ ℳ ℵ ℶ ℷ ℸ") }],
	},
	{
		name: "Operators",
		sections: [
			{ title: "Common binary", chars: chars("+ − ÷ × ± ∓ ∝ / ∗ ∘ ⋅ · ∩ ∪ ⊎ ⊓ ⊔ ∧ ∨") },
			{ title: "Common relational", chars: chars("= ≠ < > ≤ ≥ ≺ ≼ ≻ ≽ ≡ ∼ ≃ ≈ ≅ ≢ ≭ ≆ ∝ ≪ ≫ ∈ ∋ ∉ ⊂ ⊃ ⊆ ⊇ ≨ ≩ ≦ ≧ ⊏ ⊐ ⊑ ⊒ ∥ ⊥ ⊢ ⊣ ⋈ ≍") },
			{ title: "Basic n-ary", chars: chars("∑ ∫ ∬ ∭ ∮ ∯ ∰ ⨍ ⨎ ⨏ ∏ ∐ ⋂ ⋃ ⋀ ⋁ ⊙ ⊗ ⊕ ⊎ ⊍") },
			{ title: "Advanced binary", chars: chars("∔ ∸ ∖ ⋒ ⋓ ⊟ ⊠ ⊡ ⊞ ⋉ ⋊ ⋋ ⋌ ⋏ ⋎ ⊖ ⊤ ⊘ ⊛ ⊚ † ‡ ⋄ ℓ") },
			{ title: "Advanced relational", chars: chars("∴ ∵ ⋘ ⋙ ≲ ≳ ≾ ≿ ≑ ≓ ⌣ ≏ ◁ ▷ ⊩ ⊫ ≖ ≗ ≜ ⇎ ◊ ◇ ≐") },
		],
	},
	{
		name: "Arrows",
		sections: [{ chars: chars("← → ↑ ↓ ↔ ↕ ⇐ ⇒ ⇑ ⇓ ⇔ ⇕ ↗ ↖ ↘ ↙ ↚ ↛ ⇎ ⇍ ↤ ↦ ⟷ ↩ ↪ ↞ ↜ ↝ ↾ ↿ ⇌ ⇋ ⇆ ⇄ ↫ ↬ ↢ ↣ ↽ ↳ ⇚ ⇛ ↻ ↺ ⊶ ⇝ ⇜") }],
	},
	{
		name: "Negated relations",
		sections: [{ chars: chars("≠ ⊀ ⊁ ⋠ ⋡ ≢ ≁ ≆ ≭ ∉ ∌ ⊄ ⊅ ≨ ≩ ⋦ ⋧ ⋢ ⋣ ⊬ ⊭ ∤ ∦") }],
	},
	{
		name: "Scripts",
		sections: [
			{ title: "Script", chars: chars("𝒜 ℬ 𝒞 𝒟 ℰ ℱ 𝒢 ℋ ℐ 𝒥 𝒦 ℒ ℳ 𝒩 𝒪 𝒫 𝒬 ℛ 𝒮 𝒯 𝒰 𝒱 𝒲 𝒳 𝒴 𝒵") },
			{ title: "Fraktur", chars: chars("𝔄 𝔅 ℭ 𝔇 𝔈 𝔉 𝔊 ℌ ℑ 𝔍 𝔎 𝔏 𝔐 𝔑 𝔒 𝔓 𝔔 ℜ 𝔖 𝔗 𝔘 𝔙 𝔚 𝔛 𝔜 ℨ 𝔞 𝔟 𝔠 𝔡 𝔢 𝔣 𝔤 𝔥 𝔦 𝔧 𝔨 𝔩 𝔪 𝔫 𝔬 𝔭 𝔮 𝔯 𝔰 𝔱 𝔲 𝔳 𝔴 𝔵 𝔶 𝔷") },
			{ title: "Double-struck", chars: chars("𝔸 𝔹 ℂ 𝔻 𝔼 𝔽 𝔾 ℍ 𝕀 𝕁 𝕂 𝕃 𝕄 ℕ 𝕆 ℙ ℚ ℝ 𝕊 𝕋 𝕌 𝕍 𝕎 𝕏 𝕐 ℤ 𝕒 𝕓 𝕔 𝕕 𝕖 𝕗 𝕘 𝕙 𝕚 𝕛 𝕜 𝕝 𝕞 𝕟 𝕠 𝕡 𝕢 𝕣 𝕤 𝕥 𝕦 𝕧 𝕨 𝕩 𝕪 𝕫") },
		],
	},
	{
		name: "Geometry",
		sections: [{ chars: chars("∟ ∠ ∡ ∢ ◺ ◢ ♯ ⊥ ∤ ∥ ∦ ∶ ∷ ∴ ∵ ∎") }],
	},
	{
		name: "Currency",
		sections: [{ chars: chars("$ ₱ ¢ £ ¤ ¥ ֏ ؋ ৲ ৳ ฿ ៛ ₠ ₡ ₢ ₣ ₤ ₥ ₦ ₧ ₨ ₩ ₪ ₫ € ₭ ₮ ₯ ₰ ₲ ₳ ₴ ₵ ₶ ₷ ₸ ₹ ₺ ₻ ₼ ₽ ₾ ₿") }],
	},
];

const item = (title, tex, face) => ({ title, tex, face });

/** Structures: each is LaTeX with "|" for the cursor. `face` draws its button, when the plain way would not. */
export const STRUCTURE_GROUPS = [
	{
		name: "Fraction",
		items: [
			item("Fraction", "\\frac{‸}{}"),
			item("Small fraction", "\\tfrac{‸}{}"),
			item("Large fraction", "\\dfrac{‸}{}"),
			item("Skewed fraction", "{‸}/{}", "{\\square}/{\\square}"),
			item("Binomial", "\\binom{‸}{}"),
			item("Continued fraction", "\\cfrac{‸}{}"),
			item("Derivative", "\\frac{d‸}{dx}", "\\frac{d\\square}{dx}"),
			item("Partial derivative", "\\frac{\\partial ‸}{\\partial x}", "\\frac{\\partial \\square}{\\partial x}"),
		],
	},
	{
		name: "Scripts",
		items: [
			item("Superscript", "x^{‸}", "x^{\\square}"),
			item("Subscript", "x_{‸}", "x_{\\square}"),
			item("Sub and superscript", "x_{‸}^{}", "x_{\\square}^{\\square}"),
			item("Left sub and superscript", "{}_{‸}^{}x", "{}_{\\square}^{\\square}x"),
		],
	},
	{
		name: "Radicals",
		items: [
			item("Square root", "\\sqrt{‸}"),
			item("Root with a degree", "\\sqrt[]{‸}", "\\sqrt[\\square]{\\square}"),
			item("Cube root", "\\sqrt[3]{‸}"),
			item("Fourth root", "\\sqrt[4]{‸}"),
		],
	},
	{
		name: "Integrals",
		items: [
			item("Integral", "\\int ‸", "\\int \\square"),
			item("Integral with limits", "\\int_{‸}^{}", "\\int_{\\square}^{\\square}"),
			item("Double integral", "\\iint ‸", "\\iint \\square"),
			item("Triple integral", "\\iiint ‸", "\\iiint \\square"),
			item("Contour integral", "\\oint ‸", "\\oint \\square"),
			item("Contour with limits", "\\oint_{‸}^{}", "\\oint_{\\square}^{\\square}"),
			item("Integral dx", "\\int ‸\\,dx", "\\int \\square\\,dx"),
			item("Definite integral dx", "\\int_{‸}^{} \\,dx", "\\int_{\\square}^{\\square} \\square\\,dx"),
		],
	},
	{
		name: "Large operators",
		items: [
			item("Sum", "\\sum_{‸}^{}", "\\sum_{\\square}^{\\square}"),
			item("Product", "\\prod_{‸}^{}", "\\prod_{\\square}^{\\square}"),
			item("Coproduct", "\\coprod_{‸}^{}", "\\coprod_{\\square}^{\\square}"),
			item("Union", "\\bigcup_{‸}^{}", "\\bigcup_{\\square}^{\\square}"),
			item("Intersection", "\\bigcap_{‸}^{}", "\\bigcap_{\\square}^{\\square}"),
			item("Big or", "\\bigvee_{‸}^{}", "\\bigvee_{\\square}^{\\square}"),
			item("Big and", "\\bigwedge_{‸}^{}", "\\bigwedge_{\\square}^{\\square}"),
			item("Big plus", "\\bigoplus_{‸}^{}", "\\bigoplus_{\\square}^{\\square}"),
			item("Big times", "\\bigotimes_{‸}^{}", "\\bigotimes_{\\square}^{\\square}"),
			item("Sum below", "\\sum_{‸}", "\\sum_{\\square}"),
		],
	},
	{
		name: "Brackets",
		items: [
			item("Parentheses", "\\left( ‸ \\right)", "\\left(\\square\\right)"),
			item("Square brackets", "\\left[ ‸ \\right]", "\\left[\\square\\right]"),
			item("Braces", "\\left\\{ ‸ \\right\\}", "\\left\\{\\square\\right\\}"),
			item("Angle brackets", "\\left\\langle ‸ \\right\\rangle", "\\left\\langle\\square\\right\\rangle"),
			item("Absolute value", "\\left| ‸ \\right|", "\\left|\\square\\right|"),
			item("Norm", "\\left\\| ‸ \\right\\|", "\\left\\|\\square\\right\\|"),
			item("Floor", "\\left\\lfloor ‸ \\right\\rfloor", "\\left\\lfloor\\square\\right\\rfloor"),
			item("Ceiling", "\\left\\lceil ‸ \\right\\rceil", "\\left\\lceil\\square\\right\\rceil"),
			item("Left brace only", "\\left\\{ ‸ \\right.", "\\left\\{\\square\\right."),
			item("Cases", "\\begin{cases} ‸ & \\\\ & \\end{cases}", "\\begin{cases}\\square&\\square\\\\\\square&\\square\\end{cases}"),
		],
	},
	{
		name: "Functions",
		items: ["sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh"].map((f) => item(f, `\\${f}(‸)`, `\\${f}(\\square)`)),
	},
	{
		name: "Accents",
		items: [
			["dot", "Dot"], ["ddot", "Double dot"], ["hat", "Hat"], ["check", "Check"], ["tilde", "Tilde"], ["acute", "Acute"], ["grave", "Grave"], ["breve", "Breve"], ["bar", "Bar"], ["vec", "Vector"],
			["overline", "Overline"], ["underline", "Underline"], ["widehat", "Wide hat"], ["widetilde", "Wide tilde"], ["overrightarrow", "Arrow over"], ["overleftarrow", "Left arrow over"], ["overbrace", "Brace over"], ["underbrace", "Brace under"],
		].map(([cmd, title]) => item(title, `\\${cmd}{‸}`, `\\${cmd}{x}`)),
	},
	{
		name: "Limits and logs",
		items: [
			item("Limit", "\\lim_{‸ \\to }", "\\lim_{\\square \\to \\square}"),
			item("Limit to infinity", "\\lim_{x \\to \\infty} ‸", "\\lim_{x \\to \\infty}\\square"),
			item("Max", "\\max_{‸}", "\\max_{\\square}"),
			item("Min", "\\min_{‸}", "\\min_{\\square}"),
			item("Log", "\\log ‸", "\\log \\square"),
			item("Log with a base", "\\log_{‸}", "\\log_{\\square}"),
			item("Natural log", "\\ln ‸", "\\ln \\square"),
			item("Exponential", "\\exp(‸)", "\\exp(\\square)"),
			item("Limit superior", "\\limsup_{‸}", "\\limsup_{\\square}"),
			item("Limit inferior", "\\liminf_{‸}", "\\liminf_{\\square}"),
		],
	},
	{
		name: "Operators",
		items: [
			item("Arrow with text above", "\\xrightarrow{‸}", "\\xrightarrow{\\square}"),
			item("Arrow with text below", "\\xrightarrow[‸]{}", "\\xrightarrow[\\square]{\\square}"),
			item("Left arrow with text", "\\xleftarrow{‸}", "\\xleftarrow{\\square}"),
			item("Text over", "\\overset{‸}{}", "\\overset{\\square}{\\square}"),
			item("Text under", "\\underset{‸}{}", "\\underset{\\square}{\\square}"),
			item("Defined as", "\\coloneqq ‸", "\\coloneqq"),
			item("Implies", "\\Longrightarrow ‸", "\\Longrightarrow"),
			item("If and only if", "\\Longleftrightarrow ‸", "\\Longleftrightarrow"),
			item("Modulo", "\\pmod{‸}", "\\pmod{\\square}"),
		],
	},
	{
		name: "Matrix",
		items: [
			item("Matrix 2 × 2", "\\begin{pmatrix} ‸ & \\\\ & \\end{pmatrix}", "\\begin{pmatrix}\\square&\\square\\\\\\square&\\square\\end{pmatrix}"),
			item("Matrix 3 × 3", "\\begin{pmatrix} ‸ & & \\\\ & & \\\\ & & \\end{pmatrix}", "\\begin{pmatrix}\\square&\\square&\\square\\\\\\square&\\square&\\square\\\\\\square&\\square&\\square\\end{pmatrix}"),
			item("Square brackets 2 × 2", "\\begin{bmatrix} ‸ & \\\\ & \\end{bmatrix}", "\\begin{bmatrix}\\square&\\square\\\\\\square&\\square\\end{bmatrix}"),
			item("Determinant 2 × 2", "\\begin{vmatrix} ‸ & \\\\ & \\end{vmatrix}", "\\begin{vmatrix}\\square&\\square\\\\\\square&\\square\\end{vmatrix}"),
			item("Norm matrix", "\\begin{Vmatrix} ‸ & \\\\ & \\end{Vmatrix}", "\\begin{Vmatrix}\\square&\\square\\\\\\square&\\square\\end{Vmatrix}"),
			item("Column vector", "\\begin{pmatrix} ‸ \\\\ \\\\ \\end{pmatrix}", "\\begin{pmatrix}\\square\\\\\\square\\\\\\square\\end{pmatrix}"),
			item("Row vector", "\\begin{pmatrix} ‸ & & \\end{pmatrix}", "\\begin{pmatrix}\\square&\\square&\\square\\end{pmatrix}"),
			item("Identity 3 × 3", "\\begin{pmatrix} 1 & 0 & 0 \\\\ 0 & 1 & 0 \\\\ 0 & 0 & 1 \\end{pmatrix}‸", "\\begin{pmatrix}1&0&0\\\\0&1&0\\\\0&0&1\\end{pmatrix}"),
			item("Dots matrix", "\\begin{pmatrix} ‸ & \\cdots & \\\\ \\vdots & \\ddots & \\vdots \\\\ & \\cdots & \\end{pmatrix}", "\\begin{pmatrix}\\square&\\cdots&\\square\\\\\\vdots&\\ddots&\\vdots\\\\\\square&\\cdots&\\square\\end{pmatrix}"),
		],
	},
];
