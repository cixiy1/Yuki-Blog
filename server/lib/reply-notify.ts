import { sendReplyMail } from "./mail";
import { resolveMailConfig } from "./mail-config";

function commentHref(target: string, origin: string, id: number) {
	let path: string;
	if (target.startsWith("dynamic:"))
		path = `/dynamic/comments/?path=${encodeURIComponent(target.slice(8))}`;
	else if (target === "guestbook" || target === "friends" || target === "about")
		path = `/${target}/`;
	else path = `/posts/${target.split("/").map(encodeURIComponent).join("/")}/`;
	return `${origin}${path}#comment-${id}`;
}

/** 审核和直接发布共用。并发审核、重复审批、作者自回都不应重复投递。 */
export async function notifyReply(
	env: Env,
	id: number,
	origin: string,
): Promise<void> {
	try {
		const parent = await env.DB.prepare(`SELECT u.email,c.target FROM comments c
			JOIN comments p ON p.id=c.parent_id AND p.target=c.target
			JOIN users u ON u.uid=p.uid
			WHERE c.id=?1 AND c.status='approved' AND p.status='approved' AND c.reply_notified_at IS NULL
				AND (c.uid IS NULL OR c.uid<>p.uid) AND u.status='active' AND u.email_verified_at IS NOT NULL
				AND u.reply_mail=1 AND u.email<>''`)
			.bind(id)
			.first<{ email: string; target: string }>();
		if (!parent || (await resolveMailConfig(env)).mode === "off") return;
		const claim =
			await env.DB.prepare(`UPDATE comments SET reply_notified_at=datetime('now')
			WHERE id=?1 AND status='approved' AND reply_notified_at IS NULL RETURNING id`)
				.bind(id)
				.first();
		if (!claim) return;
		const sent = await sendReplyMail(
			env,
			parent.email,
			commentHref(parent.target, origin, id),
		);
		if (!sent.ok || !sent.sent) console.warn("[reply] 邮件未发出", id);
	} catch {
		console.warn("[reply] 通知失败", id);
	}
}
