import {
	cleanReadingValue,
	isKind,
	type Kind,
	type ReaderMutation,
	type ReaderRow,
	type ReaderSnapshot,
	type ReadingPost,
	type Values,
	validId,
} from "./reader-model";

const endpoint = "/api/me/reading";
const prefix = "yb.reader.pending.";
const logoutKey = "yb.reader.reset";
const rowKey = (kind: Kind, entry: string) => `${kind}:${entry}`;
type Conflict = { local: ReaderMutation; remote: ReaderRow | null };
export function resetReading(): void {
	try {
		for (const key of Object.keys(localStorage))
			if (key.startsWith(prefix)) localStorage.removeItem(key);
		localStorage.setItem(logoutKey, String(Date.now()));
	} catch {
		/* Private mode may block storage. */
	}
	window.dispatchEvent(new Event("yb:signout"));
}

function pendingFor(uid: number): ReaderMutation[] {
	const rows: ReaderMutation[] = [];
	try {
		for (const key of Object.keys(localStorage)) {
			if (!key.startsWith(`${prefix + uid}.`)) continue;
			try {
				const r = JSON.parse(
					localStorage.getItem(key) || "null",
				) as ReaderMutation;
				if (
					r?.uid === uid &&
					isKind(r.kind) &&
					validId(r.mutation) &&
					typeof r.entry === "string" &&
					Number.isSafeInteger(r.base) &&
					cleanReadingValue(r.kind, r.value) !== undefined
				)
					rows.push(r);
			} catch {
				localStorage.removeItem(key);
			}
		}
	} catch {
		return [];
	}
	return rows;
}

export class ReadingSync extends EventTarget {
	uid = 0;
	posts: ReadingPost[] = [];
	status: "loading" | "offline" | "ready" | "guest" = "loading";
	records: Map<string, ReaderRow> = new Map();
	pending: Map<string, ReaderMutation> = new Map();
	conflicts: Map<string, Conflict> = new Map();
	warning = "";
	private epoch = 0;
	private running = false;
	private refreshAgain = false;
	private inflight = "";
	private stopped = false;
	private timer = 0;
	private publish() {
		this.dispatchEvent(new Event("change"));
	}
	private onReset = () => {
		this.clear();
	};
	private onStorage = (event: StorageEvent) => {
		if (event.key === logoutKey) this.clear();
	};
	private visible = () => {
		if (!document.hidden) void this.refresh();
	};
	private reconnect = () => {
		void this.refresh();
	};
	private offline = () => {
		this.status = "offline";
		this.publish();
	};
	start(): void {
		this.stopped = false;
		window.addEventListener("yb:signout", this.onReset);
		window.addEventListener("storage", this.onStorage);
		window.addEventListener("online", this.reconnect);
		window.addEventListener("offline", this.offline);
		window.addEventListener("focus", this.visible);
		document.addEventListener("visibilitychange", this.visible);
		this.timer = window.setInterval(this.visible, 45000);
		void this.refresh();
	}
	stop(): void {
		this.stopped = true;
		window.clearInterval(this.timer);
		window.removeEventListener("yb:signout", this.onReset);
		window.removeEventListener("storage", this.onStorage);
		window.removeEventListener("online", this.reconnect);
		window.removeEventListener("offline", this.offline);
		window.removeEventListener("focus", this.visible);
		document.removeEventListener("visibilitychange", this.visible);
	}
	private clear() {
		this.epoch++;
		for (const item of this.pending.values()) this.forget(item);
		this.uid = 0;
		this.posts = [];
		this.records.clear();
		this.pending.clear();
		this.conflicts.clear();
		this.status = "guest";
		this.warning = "";
		this.publish();
	}
	private store(item: ReaderMutation) {
		if (this.posts.some((p) => p.slug === item.entry && p.restricted)) return;
		try {
			localStorage.setItem(
				`${prefix + item.uid}.${item.mutation}`,
				JSON.stringify(item),
			);
		} catch {
			this.warning = "无法写入本地存储，联网前请勿离开此页。";
		}
	}
	private forget(item: ReaderMutation) {
		try {
			localStorage.removeItem(`${prefix + item.uid}.${item.mutation}`);
		} catch {}
	}
	async refresh(): Promise<void> {
		if (this.running) {
			this.refreshAgain = true;
			return;
		}
		this.running = true;
		const epoch = this.epoch;
		try {
			const result = await fetch(endpoint, {
				cache: "no-store",
				signal: AbortSignal.timeout(10000),
			});
			if (epoch !== this.epoch || this.stopped) return;
			if ([401, 403].includes(result.status)) {
				this.clear();
				return;
			}
			if (!result.ok) throw new Error("sync");
			const snapshot = (await result.json()) as ReaderSnapshot;
			if (epoch !== this.epoch || this.stopped) return;
			if (this.uid && this.uid !== snapshot.uid) {
				this.clear();
				return;
			}
			if (!this.uid) {
				this.uid = snapshot.uid;
				for (const item of pendingFor(this.uid))
					this.pending.set(item.mutation, item);
			}
			this.status = "ready";
			this.posts = snapshot.posts;
			this.records = new Map(
				snapshot.records.map((row) => [rowKey(row.kind, row.entry), row]),
			);
			// A revoked article can disappear while a device is offline.
			const visible = new Set(this.posts.map((p) => p.slug));
			for (const item of this.pending.values()) {
				if (
					(item.kind === "shelf" || item.kind === "progress") &&
					!visible.has(item.entry)
				) {
					this.drop(item);
				}
			}
			this.publish();
		} catch {
			if (epoch === this.epoch) this.offline();
		} finally {
			this.running = false;
			this.next();
		}
	}
	private next() {
		if (this.refreshAgain && !this.stopped) {
			this.refreshAgain = false;
			void this.refresh();
		} else if (
			this.status === "ready" &&
			this.uid &&
			[...this.pending.keys()].some((id) => !this.conflicts.has(id))
		)
			void this.flush();
	}
	private drop(item: ReaderMutation) {
		this.forget(item);
		this.pending.delete(item.mutation);
		this.conflicts.delete(item.mutation);
	}
	visibleRows(): ReaderRow[] {
		const merged = new Map(this.records);
		for (const item of this.pending.values()) {
			const key = rowKey(item.kind, item.entry);
			merged.set(key, {
				kind: item.kind,
				entry: item.entry,
				value: item.value,
				updated: Date.now(),
				version: item.base,
			});
		}
		return [...merged.values()]
			.filter((row) => row.value !== null)
			.sort((a, b) => b.updated - a.updated);
	}
	get<K extends Kind>(kind: K, entry: string): Values[K] | undefined {
		return this.visibleRows().find(
			(row) => row.kind === kind && row.entry === entry,
		)?.value as Values[K] | undefined;
	}
	change<K extends Kind>(
		kind: K,
		entry: string,
		value: Values[K] | null,
	): void {
		if (!this.uid || this.stopped) return;
		const clean = cleanReadingValue(kind, value);
		if (clean === undefined) return;
		const key = rowKey(kind, entry);
		const current = this.records.get(key);
		const queued = [...this.pending.values()].filter(
			(p) => p.entry === entry && p.kind === kind,
		);
		if (queued.some((p) => this.conflicts.has(p.mutation))) {
			this.warning = "此项在另一台设备上有修改，请先处理冲突。";
			this.publish();
			return;
		}
		for (const old of queued)
			if (old.mutation !== this.inflight) this.drop(old);
		const item = {
			mutation: crypto.randomUUID(),
			uid: this.uid,
			kind,
			entry,
			value: clean,
			base: current?.version ?? 0,
		};
		this.pending.set(item.mutation, item);
		this.store(item);
		this.publish();
		if (this.status === "ready") void this.flush();
	}
	resolve(id: string, keepLocal: boolean): void {
		const conflict = this.conflicts.get(id);
		if (!conflict) return;
		const { local } = conflict;
		this.drop(local);
		this.warning = "";
		if (keepLocal) this.change(local.kind, local.entry, local.value);
		else this.publish();
	}
	private async flush() {
		if (this.running || !this.uid) return;
		this.running = true;
		const epoch = this.epoch;
		try {
			for (const item of this.pending.values()) {
				if (this.conflicts.has(item.mutation)) continue;
				this.inflight = item.mutation;
				const result = await fetch(endpoint, {
					method: "PUT",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(item),
					keepalive: true,
					signal: AbortSignal.timeout(12000),
				});
				if (epoch !== this.epoch) return;
				if ([401, 403].includes(result.status)) {
					this.clear();
					return;
				}
				if ([400, 404].includes(result.status)) {
					this.drop(item);
					this.warning = "文章不可用或该项无法同步。";
					continue;
				}
				if (!result.ok && result.status !== 409) throw new Error("sync");
				const data = (await result.json()) as {
					row?: ReaderRow;
					current?: ReaderRow;
				};
				if (epoch !== this.epoch) return;
				const key = rowKey(item.kind, item.entry);
				if (result.status === 409) {
					if (data.current) this.records.set(key, data.current);
					const next = [...this.pending.values()].find(
						(r) =>
							r.kind === item.kind &&
							r.entry === item.entry &&
							r.mutation !== item.mutation,
					);
					if (next) this.drop(item);
					this.conflicts.set((next ?? item).mutation, {
						local: next ?? item,
						remote: data.current ?? null,
					});
				} else if (data.row) {
					this.records.set(key, data.row);
					this.drop(item);
					for (const next of this.pending.values()) {
						if (
							next.kind === item.kind &&
							next.entry === item.entry &&
							next.base === item.base
						) {
							next.base = data.row.version;
							this.store(next);
						}
					}
				} else throw new Error("invalid response");
			}
		} catch {
			if (epoch === this.epoch) this.offline();
		} finally {
			this.inflight = "";
			this.running = false;
			this.publish();
			this.next();
		}
	}
}
