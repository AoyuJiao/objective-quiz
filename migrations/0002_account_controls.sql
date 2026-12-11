ALTER TABLE users ADD COLUMN password_salt TEXT;
ALTER TABLE users ADD COLUMN reset_expires INTEGER;
ALTER TABLE users ADD COLUMN reset_used INTEGER NOT NULL DEFAULT 0;
CREATE TABLE site_settings(id INTEGER PRIMARY KEY CHECK(id=1), registration_open INTEGER NOT NULL CHECK(registration_open IN (0,1)), initialized INTEGER NOT NULL CHECK(initialized IN (0,1)));
INSERT INTO site_settings SELECT 1,0,EXISTS(SELECT 1 FROM bootstrap);
DROP TABLE bootstrap;
DROP INDEX banks_owner_slug_active;
ALTER TABLE events ADD COLUMN actor TEXT;
ALTER TABLE events ADD COLUMN bank_id TEXT;
-- Earlier announcements had no attribution. Remove their free-text details on upgrade.
UPDATE events SET detail='' WHERE actor IS NULL;
-- Old versions merged multiple authors into one patch without field-level attribution.
-- Discard those legacy shared patches rather than retain untraceable contributions.
INSERT INTO events(label,detail,created) SELECT '公开勘误格式已更新','旧版公开勘误需要重新发布；个人勘误保留。',unixepoch()*1000 WHERE EXISTS(SELECT 1 FROM public_patches);
DELETE FROM public_patches;
CREATE INDEX banks_owner ON banks(owner);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX grants_issuer ON grants(issuer);
CREATE INDEX personal_bank ON personal_patches(bank_id);
CREATE INDEX public_patch_author ON public_patches(by_user);
CREATE INDEX attempts_bank ON attempts(bank_id);
CREATE INDEX rounds_user ON rounds(user_id);
CREATE INDEX mistakes_bank ON mistakes(bank_id);
CREATE INDEX favorites_bank ON favorites(bank_id);
CREATE INDEX events_actor ON events(actor);
CREATE INDEX events_bank ON events(bank_id);
CREATE TRIGGER remove_account BEFORE DELETE ON users BEGIN
  DELETE FROM sessions WHERE user_id=OLD.id;
  DELETE FROM grants WHERE user_id=OLD.id OR issuer=OLD.id;
  DELETE FROM audit WHERE actor=OLD.id OR target=OLD.id;
  DELETE FROM events WHERE actor=OLD.id OR bank_id IN (SELECT id FROM banks WHERE owner=OLD.id);
  DELETE FROM personal_patches WHERE user_id=OLD.id OR bank_id IN (SELECT id FROM banks WHERE owner=OLD.id);
  DELETE FROM public_patches WHERE by_user=OLD.id OR bank_id IN (SELECT id FROM banks WHERE owner=OLD.id);
  DELETE FROM attempts WHERE user_id=OLD.id OR bank_id IN (SELECT id FROM banks WHERE owner=OLD.id);
  DELETE FROM mistakes WHERE user_id=OLD.id OR bank_id IN (SELECT id FROM banks WHERE owner=OLD.id);
  DELETE FROM favorites WHERE user_id=OLD.id OR bank_id IN (SELECT id FROM banks WHERE owner=OLD.id);
  DELETE FROM rounds WHERE user_id=OLD.id;
  DELETE FROM banks WHERE owner=OLD.id;
END;
