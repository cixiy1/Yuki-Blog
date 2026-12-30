type Asset = {
	name: string;
	url: string;
	origin: "public" | "blob" | "external" | "content";
};

async function getMedia<T>(path: string, body?: unknown): Promise<T> {
	const res = await fetch(
		`/api/media${path}`,
		body === undefined
			? {}
			: {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(body),
				},
	);
	const data = (await res.json()) as T & { message?: string };
	if (!res.ok) throw new Error(data.message ?? "图片请求失败");
	return data;
}

// 正方形头像只保存裁切后的新图片，避免附带相机定位等原图元数据。
async function resizeAvatar(
	file: File,
): Promise<{ mime: string; data: string }> {
	if (
		!/^image\/(?:png|jpeg|webp|gif|avif)$/.test(file.type) ||
		file.size > 12 * 1024 ** 2
	)
		throw new Error("请选择不超过 12 MB 的常用图片");
	const image = await createImageBitmap(file);
	try {
		const side = Math.min(image.width, image.height);
		const canvas = document.createElement("canvas");
		canvas.height = canvas.width = Math.min(480, side);
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("当前浏览器无法处理图片");
		ctx.drawImage(
			image,
			(image.width - side) / 2,
			(image.height - side) / 2,
			side,
			side,
			0,
			0,
			canvas.width,
			canvas.height,
		);
		let url = canvas.toDataURL("image/webp", 0.88);
		if (url.length > 1100000) url = canvas.toDataURL("image/jpeg", 0.85);
		return { mime: url.slice(5, url.indexOf(";")), data: url.split(",")[1] };
	} finally {
		image.close();
	}
}

export function setupAvatarPicker(
	root: HTMLElement,
	input: HTMLInputElement,
): void {
	const upload = root.querySelector<HTMLInputElement>("[data-avatar-upload]");
	const open = root.querySelector<HTMLButtonElement>("[data-avatar-open]");
	const dialog = root.querySelector<HTMLDialogElement>("[data-avatar-library]");
	const note = root.querySelector<HTMLElement>("[data-avatar-note]");
	if (!upload || !open || !dialog || !note) return;
	function pick(url: string) {
		input.value = url;
		input.dispatchEvent(new Event("input"));
		if (note) note.textContent = "已更新预览，保存资料后生效。";
		dialog?.close();
	}
	upload.onchange = async () => {
		const file = upload.files?.[0];
		if (!file) return;
		note.textContent = "正在处理头像…";
		upload.disabled = open.disabled = true;
		try {
			const result = await getMedia<{ media: { url: string } }>(
				"",
				await resizeAvatar(file),
			);
			pick(result.media.url);
		} catch (e) {
			note.textContent = e instanceof Error ? e.message : "上传失败";
		} finally {
			upload.disabled = open.disabled = false;
			upload.value = "";
		}
	};
	const list = dialog.querySelector<HTMLElement>("[data-images]");
	const search = dialog.querySelector<HTMLInputElement>("input");
	if (!list || !search) return;
	dialog
		.querySelector("button")
		?.addEventListener("click", () => dialog.close());
	open.onclick = async () => {
		search.value = "";
		dialog.showModal();
		list.textContent = "加载中…";
		try {
			const { files } = await getMedia<{ files: Asset[] }>("/library");
			function render() {
				if (!list || !search) return;
				const term = search.value.toLowerCase().trim();
				const visible = files.filter(
					(file) =>
						file.origin !== "content" &&
						file.url.length <= 400 &&
						file.name.toLowerCase().includes(term),
				);
				list.replaceChildren();
				for (const file of visible) {
					const btn = document.createElement("button");
					btn.type = "button";
					btn.title = file.name;
					const img = new Image();
					img.src = file.url;
					img.alt = file.name;
					img.loading = "lazy";
					img.referrerPolicy = "no-referrer";
					img.className = "aspect-square w-full rounded-xl object-cover";
					btn.append(img);
					btn.onclick = async () => {
						try {
							if (file.origin === "external")
								await getMedia("/external", { url: file.url });
							pick(file.url);
						} catch {
							list.textContent = "无法选用这条外链，请重试。";
						}
					};
					list.append(btn);
				}
				if (!visible.length) list.textContent = "暂无匹配图片";
			}
			search.oninput = render;
			render();
		} catch (e) {
			list.textContent = e instanceof Error ? e.message : "媒体库读取失败";
		}
	};
}
