// The Code panel's guide: how to write a canvas as code, line by line, with
// examples that draw a diagram in one tap (controllers/canvas/canvas.js puts
// an example on a page of its own).
import { esc } from "./render.js";

export const EXAMPLES = [
	{
		id: "flow",
		name: "A flowchart",
		code: `page "Flowchart"
oval #start x=0 y=0 w=176 h=64 fill=green text="Start"
rectangle #step x=0 y=128 w=176 h=80 fill=blue text="Do the next thing"
kite #check x=16 y=272 w=144 h=112 fill=yellow text="Done?"
oval #end x=0 y=448 w=176 h=64 fill=pink text="Finish"
arrow #a1 from=start:b to=step:t
arrow #a2 from=step:b to=check:t
arrow #a3 from=check:b to=end:t
arrow #a4 from=check:r to=step:r
text #yes x=96 y=400 text="Yes" size=s textColor=gray
text #no x=192 y=300 text="Not yet" size=s textColor=gray`,
	},
	{
		id: "mind",
		name: "A mind map",
		code: `page "Mind map"
ellipse #idea x=192 y=160 w=176 h=96 fill=violet tone=bold text="Big idea" textColor=ink
rectangle #why x=0 y=0 w=144 h=64 fill=yellow text="Why"
rectangle #how x=432 y=0 w=144 h=64 fill=green text="How"
rectangle #who x=0 y=352 w=144 h=64 fill=blue text="Who"
rectangle #when x=432 y=352 w=144 h=64 fill=pink text="When"
line #l1 from=idea:l to=why:b route=arc bend=0.25
line #l2 from=idea:r to=how:b route=arc bend=-0.25
line #l3 from=idea:l to=who:t route=arc bend=-0.25
line #l4 from=idea:r to=when:t route=arc bend=0.25`,
	},
	{
		id: "board",
		name: "A to-do board",
		code: `page "To-do board"
frame #todo x=0 y=0 w=224 h=320 name="To do"
frame #doing x=256 y=0 w=224 h=320 name="Doing"
frame #done x=512 y=0 w=224 h=320 name="Done"
rectangle #t1 x=16 y=16 w=192 h=64 fill=yellow text="Plan the trip"
rectangle #t2 x=16 y=96 w=192 h=64 fill=yellow text="Call Mom"
rectangle #t3 x=272 y=16 w=192 h=64 fill=blue text="Write the story"
rectangle #t4 x=528 y=16 w=192 h=64 fill=green look=shadow text="Water the plants"
icon #i1 x=688 y=-40 w=32 h=32 icon=lucide:check color=green`,
	},
	{
		id: "system",
		name: "How an app works",
		code: `page "App"
rectangle #phone x=0 y=64 w=160 h=96 fill=gray text="Your phone"
cylinder #db x=480 y=40 w=128 h=144 fill=teal text="Saved notes"
hexagon #app x=224 y=64 w=192 h=96 fill=orange tone=bold look=shadow text="The app"
icon #cloud x=272 y=232 w=48 h=48 icon=lucide:cloud color=blue
arrow #a1 from=phone:r to=app:l startHead=1
arrow #a2 from=app:r to=db:l startHead=1
arrow #a3 from=app:b to=cloud:t dash=1 route=straight
comment #c1 x=400 y=24 text="Everything stays on the device first"`,
	},
];

const row = (k, v) => `<tr><th scope="row"><code>${esc(k)}</code></th><td>${v}</td></tr>`;

export function codeGuideHTML() {
	return `
<div class="cv-guide__body">
	<h3>Write a picture</h3>
	<p>Each line is one element on the board. It starts with <b>what it is</b>, then its <b>name</b> (after <code>#</code>), then <b>details</b> as <code>key=value</code>. Press <b>Apply</b> (or Ctrl+Enter) to draw it. Change the picture, and the code changes too.</p>
	<pre><code>rectangle #hello x=0 y=0 w=160 h=96 fill=yellow text="Hello"</code></pre>
	<ul>
		<li><b>x</b> and <b>y</b> say where (right and down). <b>w</b> and <b>h</b> say how wide and tall. The dots on the board are 16 apart, so numbers like 16, 32, 64, 160 line up neatly.</li>
		<li>Words with spaces go in "double quotes". Use <code>\\n</code> for a new line.</li>
		<li>A line starting with <code>#</code> is a note to yourself. It isn't drawn.</li>
		<li>Leave a detail out, and it uses the usual one.</li>
	</ul>

	<h3>Pages</h3>
	<p><code>page "Ideas"</code> starts a new page. Everything under it goes on that page.</p>

	<h3>Shapes</h3>
	<p><code>rectangle</code>, <code>ellipse</code>, <code>oval</code>, <code>kite</code>, <code>triangle</code>, <code>parallelogram</code>, <code>trapezoid</code>, <code>hexagon</code>, <code>star</code>, <code>heart</code>, <code>cylinder</code>, <code>cube</code></p>
	<table>
		${row("fill", "the inside color, or <code>none</code>")}
		${row("tone", "<code>light</code> or <code>bold</code> fill")}
		${row("stroke", "the border color")}
		${row("look", "<code>plain</code>, <code>shadow</code> or <code>watercolor</code>")}
		${row("weight", "border thickness: <code>s</code>, <code>m</code>, <code>l</code>, <code>xl</code>")}
		${row("dash", "<code>1</code> for a dashed border")}
		${row("text", "words inside the shape")}
		${row("size / font / textColor", "the words' size (<code>s</code>, <code>m</code>, <code>l</code>), font (<code>sans</code>, <code>serif</code>, <code>mono</code>) and color")}
		${row("textAlign", "how the words line up: <code>left</code>, <code>center</code> or <code>right</code> (a text starts at the left, a shape's label in the middle)")}
	</table>

	<h3>Colors</h3>
	<p><code>ink</code>, <code>gray</code>, <code>red</code>, <code>orange</code>, <code>yellow</code>, <code>green</code>, <code>teal</code>, <code>blue</code>, <code>violet</code>, <code>pink</code></p>

	<h3>Arrows and lines</h3>
	<p>Join two elements by their names and a side: <code>t</code> top, <code>r</code> right, <code>b</code> bottom, <code>l</code> left. The arrow then follows them when they move.</p>
	<pre><code>arrow #go from=hello:r to=world:l</code></pre>
	<table>
		${row("route", "<code>elbow</code> (the usual for arrows), <code>straight</code> or <code>arc</code>")}
		${row("bend", "how far an arc curves, from -1 to 1")}
		${row("split", "where an elbow turns, from 0 (near the start) to 1 (near the end)")}
		${row("startHead / endHead", "<code>1</code> or <code>0</code> for a head at that end")}
		${row("x1 y1 x2 y2", "the ends, for an arrow not joined to anything")}
	</table>
	<p>A <code>line</code> is an arrow without heads.</p>

	<h3>Everything else</h3>
	<table>
		${row("text", '<code>text #t x=0 y=0 text="Hi" size=l font=serif</code>')}
		${row("icon", '<code>icon #i x=0 y=0 w=48 h=48 icon=lucide:heart color=red</code> (any Lucide name, or <code>brand:github</code>)')}
		${row("frame", '<code>frame #f x=0 y=0 w=320 h=224 name="Ideas"</code>')}
		${row("comment", '<code>comment #c x=0 y=0 text="Check this"</code> (a numbered pin)')}
		${row("card / box", "a card or a Shelf box, by its id (<code>noteId=…</code>, <code>boxId=…</code>); easier added with Alt+C and Alt+S")}
		${row("group", "elements with the same <code>group=</code> name move together")}
		${row("locked", "<code>1</code> to keep it from moving")}
	</table>

	<h3>Try one</h3>
	<p>Each goes on a new page of this canvas.</p>
	<div class="cv-guide__examples">${EXAMPLES.map((e) => `<button type="button" class="cv__code-btn" data-example="${e.id}">${esc(e.name)}</button>`).join("")}</div>

	<h3>Tips</h3>
	<ul>
		<li>Copy things on the board (Ctrl+C) and paste into any text: you get their code. Paste code onto the board (Ctrl+V), and it draws.</li>
		<li>Give things short names you can read, like <code>#start</code>, so arrows are easy to write.</li>
		<li>If a line can't be read, the rest still draws, and the line number shows under the code.</li>
	</ul>
</div>`;
}
