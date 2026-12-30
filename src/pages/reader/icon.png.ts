import sharp from "sharp";
export async function GET(): Promise<Response> {
	const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="110" fill="#155e50"/>
 <path d="M96 154 Q183 131 244 177 V382 Q177 343 96 362Z M416 154 Q329 131 268 177 V382 Q335 343 416 362Z" fill="#f6fbef"/>
 <path d="M316 98h44v152l-22-18-22 18Z" fill="#efbf63"/></svg>`;
	const icon = await sharp(Buffer.from(mark)).png().toBuffer();
	return new Response(new Uint8Array(icon), {
		headers: { "Content-Type": "image/png" },
	});
}
