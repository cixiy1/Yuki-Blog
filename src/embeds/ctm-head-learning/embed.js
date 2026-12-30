const records = [
	[
		0.20158028602600098, 0.20175665616989136, 0.20089052617549896,
		0.19731558859348297,
	],
	[
		0.2851128578186035, 0.324357807636261, 0.2969338595867157,
		0.29914748668670654,
	],
	[
		0.47254645824432373, 0.47647470235824585, 0.4626926779747009,
		0.4788603186607361,
	],
	[
		0.6966465711593628, 0.6793799996376038, 0.6822739243507385,
		0.7207653522491455,
	],
	[
		0.8551044464111328, 0.8797489404678345, 0.8701511025428772,
		0.9048402309417725,
	],
	[
		0.9514685869216919, 0.9459192156791687, 0.9495429396629333,
		0.9740703105926514,
	],
	[
		0.9454332590103149, 0.9336249828338623, 0.9425016641616821,
		0.9719251394271851,
	],
];
const results = [
	[225, 48, 0, 0],
	[223, 47, 7, 5],
	[224, 47, 5, 4],
	[216, 42, 14, 5],
	[222, 48, 5, 2],
	[224, 48, 6, 5],
	[223, 46, 11, 9],
	[177, 21, 54, 6],
	[222, 48, 9, 6],
	[209, 36, 23, 7],
	[219, 45, 12, 6],
	[157, 3, 75, 7],
	[222, 46, 18, 15],
	[198, 29, 36, 9],
	[209, 31, 27, 11],
	[128, 0, 114, 17],
];
// 只在本页计算。第四、五个面板展示保存的测量，不调用模型。
const $ = (id) => document.getElementById(id);
const fmt = (n, d = 3) =>
	Number(n)
		.toFixed(d)
		.replace(/^-0\.000$/, "0.000");
const pct = (x) => `${fmt(x * 100, 2)}%`;
const set = (id, value) => ($(id).textContent = value);
const metrics = (id, entries) =>
	($(id).innerHTML = entries
		.map(
			([label, value]) => `<div><small>${label}</small><b>${value}</b></div>`,
		)
		.join(""));
const splitBar = (label, a) =>
	'<div class="bar-label">' +
	label +
	"<span>" +
	pct(a) +
	"　/　" +
	pct(1 - a) +
	'</span></div><div class="bar"><i style="width:' +
	100 * a +
	'%"></i></div>';
const plot = (id, series, xmax, ymax, axis, point = null) => {
	const X = (x) => 44 + (488 * x) / xmax;
	const Y = (y) => 183 - (162 * y) / ymax;
	const colors = ["#076a65", "#bb511e", "#5e51a4", "#287db6"];
	let out = "";
	for (let t = 0; t <= 4; t++) {
		const y = Y((t * ymax) / 4);
		out +=
			'<path stroke="#cedbd5" stroke-dasharray="3 4" d="M44 ' +
			y +
			'H532"/><text text-anchor="end" x="36" y="' +
			(y + 5) +
			'">' +
			Math.round((t * ymax) / 4) +
			"</text>";
	}
	for (const [i, s] of series.entries()) {
		const color = colors[i];
		const pts = s.map(([x, y]) => `${X(x)},${Y(y)}`).join(" ");
		out +=
			'<polyline points="' +
			pts +
			'" fill="none" stroke="' +
			color +
			'" stroke-width="2.7" stroke-linejoin="round"/>';
		if (s.length < 10)
			for (const [x, y] of s)
				out +=
					'<circle cx="' +
					X(x) +
					'" cy="' +
					Y(y) +
					'" r="3.6" fill="' +
					color +
					'"/>';
	}
	if (point)
		out +=
			'<path d="M' +
			X(point[0]) +
			" 183V" +
			Y(point[1]) +
			'" stroke="#bb511e" stroke-dasharray="3 3"/><circle cx="' +
			X(point[0]) +
			'" cy="' +
			Y(point[1]) +
			'" r="6" stroke="white" stroke-width="2" fill="#bb511e"/>';
	for (const [x, label] of axis)
		out +=
			'<text x="' +
			X(x) +
			'" y="205" text-anchor="middle">' +
			label +
			"</text>";
	$(id).innerHTML = out;
};
if ($("m1")) {
	function one() {
		const w = +$("w").value;
		const rate = +$("rate").value;
		const L = (x) => 2 * (x - 3) ** 2;
		const grad = 4 * (w - 3);
		const w2 = w - rate * grad;
		set("wn", fmt(w, 2));
		set("rn", fmt(rate, 3));
		metrics("m1", [
			["当前损失", fmt(L(w))],
			["斜率", fmt(grad)],
			["更新后 w", fmt(w2)],
			["更新后损失", fmt(L(w2))],
		]);
		plot(
			"plot1",
			[Array.from({ length: 121 }, (_, i) => [i / 20, L(i / 20)])],
			6,
			20,
			Array.from({ length: 7 }, (_, i) => [i, i]),
			[w, L(w)],
		);
		$("step1").disabled = w2 < 0 || w2 > 6;
		set(
			"hint1",
			$("step1").disabled
				? "下一步超出图中范围。请把学习率调低一些。"
				: w === 3
					? "已到最低点，斜率为零。"
					: rate === 0
						? "学习率为零，参数保持不变。"
						: Math.abs(L(w2) - L(w)) < 1e-9
							? "两点等高，再走一步看看。"
							: L(w2) > L(w)
								? "这一步损失更大。试试缩小学习率。"
								: "下一步更接近最低点。",
		);
	}
	$("rate").oninput = $("w").oninput = one;
	$("step1").onclick = () => {
		$("w").value = 3 + (1 - 4 * +$("rate").value) * (+$("w").value - 3);
		one();
	};
	$("reset1").onclick = () => {
		$("w").value = 1;
		$("rate").value = 0.1;
		one();
	};
	one();
}
if ($("m2")) {
	function attention() {
		const w = +$("query").value;
		const a = 1 / (1 + Math.exp(-4 * w));
		const z = 2 * a - 1;
		const grad = (z - 1) * 8 * a * (1 - a);
		set("qn", fmt(w, 3));
		$("read").innerHTML = splitBar("A → O　/　C → H", a);
		metrics("m2", [
			["查询 q", fmt(2 * w)],
			["混合读数", fmt(z, 4)],
			["损失", fmt(0.5 * (z - 1) ** 2, 4)],
			["参数梯度", fmt(grad, 4)],
		]);
	}
	$("query").oninput = attention;
	$("before").onclick = () => {
		$("query").value = 0;
		attention();
	};
	$("after").onclick = () => {
		$("query").value = 0.25;
		attention();
	};
	attention();
}
if ($("m3")) {
	function train() {
		const mode = $("mode").value;
		const steps = +$("steps").value;
		const curves = [[], []];
		let p =
			mode === "equal"
				? [0, 0, 0.2, 0.2, 0.2, 0.2]
				: mode === "swap"
					? [-0.1, 0.1, 0.1, 0.3, 0.3, 0.1]
					: [0.1, -0.1, 0.3, 0.1, 0.1, 0.3];
		for (let t = 0; t <= steps; t++) {
			const a = p.slice(0, 2).map((d) => 1 / (1 + Math.exp(-d)));
			const grad = Array(6).fill(0);
			let loss = 0;
			for (const x of [-1, 1])
				for (const y of [-1, 1]) {
					const z = a.map((v) => v * x + (1 - v) * y);
					for (let r = 0; r < 2; r++) {
						const err =
							p[2 + 2 * r] * z[0] +
							p[3 + 2 * r] * z[1] -
							(r === 0 || mode === "same" ? x : y);
						loss += (err * err) / 8;
						for (let h = 0; h < 2; h++) {
							const j = 2 + 2 * r + h;
							grad[j] += (err * z[h]) / 4;
							grad[h] += (err * p[j] * (x - y) * a[h] * (1 - a[h])) / 4;
						}
					}
				}
			for (let h = 0; h < 2; h++) curves[h].push([t, 100 * a[h]]);
			if (t === steps) {
				set("sn", `${t} 步`);
				metrics("m3", [
					["头 1 读第一张", pct(a[0])],
					["头 2 读第一张", pct(a[1])],
					["平均损失", loss < 1e-6 ? loss.toExponential(2) : fmt(loss, 6)],
				]);
				set(
					"params",
					"d₁ = " +
						fmt(p[0], 5) +
						"　d₂ = " +
						fmt(p[1], 5) +
						"\nW 第一行　" +
						fmt(p[2], 5) +
						"　" +
						fmt(p[3], 5) +
						"\nW 第二行　" +
						fmt(p[4], 5) +
						"　" +
						fmt(p[5], 5),
				);
				$("more").disabled = $("add").disabled = t === 200;
			}
			p = p.map((v, i) => v - 0.2 * grad[i]);
		}
		plot(
			"plot3",
			curves,
			200,
			100,
			[0, 50, 100, 150, 200].map((i) => [i, i]),
		);
	}
	$("steps").oninput = $("mode").onchange = train;
	for (const [id, n] of [
		["add", 1],
		["more", 10],
		["reset3", 0],
		["end", 200],
	])
		$(id).onclick = () => {
			$("steps").value = n === 0 ? 0 : Math.min(200, +$("steps").value + n);
			train();
		};
	train();
}
if ($("m4")) {
	function stages() {
		const h = +$("head").value;
		const name = [
			"初始",
			"查 100",
			"查 200",
			"查 300",
			"查 500",
			"比 500",
			"续 300",
		];
		const values = records.map((row) =>
			h === 4 ? row.reduce((v, n) => v + n, 0) / 4 : row[h],
		);
		plot(
			"plot4",
			[values.map((n, i) => [i, 100 * n])],
			6,
			100,
			name.map((v, i) => [i, v]),
		);
		metrics("m4", [
			["起始比例", pct(values[0])],
			["最高比例", pct(Math.max(...values))],
			["末次比例", pct(values[6])],
		]);
	}
	$("head").onchange = stages;
	stages();
}
if ($("m5")) {
	const boxes = [...document.querySelectorAll("#switches input")];
	function mask() {
		const n = boxes.reduce((m, b, i) => m + (b.checked ? 1 << i : 0), 0);
		const [right, all, lost, gained] = results[n];
		metrics("m5", [
			["判断正确", `${right} / 256`],
			["整表全对", `${all} / 64`],
			["相对完整模型", `${right - 225} 题`],
		]);
		set(
			"explain",
			n === 0
				? "当前保留了所有头。"
				: "已切断第 " +
						boxes
							.map((b, i) => (b.checked ? i + 1 : ""))
							.filter(Boolean)
							.join("、") +
						" 头。与完整模型相比，" +
						lost +
						" 题由对转错，" +
						gained +
						" 题由错转对。",
		);
	}
	for (const b of boxes) b.onchange = mask;
	$("clear").onclick = () => {
		for (const box of boxes) box.checked = false;
		mask();
	};
	mask();
}
