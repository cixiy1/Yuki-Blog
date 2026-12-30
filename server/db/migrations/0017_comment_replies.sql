-- 回复邮件只对已验证的账号发送，每条回复最多领取一次发信任务。
ALTER TABLE comments ADD COLUMN reply_notified_at TEXT;
ALTER TABLE users ADD COLUMN reply_mail INTEGER NOT NULL DEFAULT 1 CHECK (reply_mail IN (0, 1));
ALTER TABLE comments ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
CREATE INDEX idx_pending_visitor ON comments(target, id) WHERE status='pending';
