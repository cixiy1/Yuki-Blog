ALTER TABLE orgs ADD COLUMN review_requested_by INTEGER;
ALTER TABLE orgs ADD COLUMN review_requested_at TEXT;
CREATE INDEX idx_org_review_queue ON posts(org_id,status,uid);
CREATE TRIGGER org_review_inactive AFTER UPDATE OF status ON orgs WHEN NEW.status<>'active' BEGIN
 UPDATE orgs SET can_review=0, review_requested_at=NULL, review_requested_by=NULL WHERE id=NEW.id;
END;
