-- The dashboard also shows the number of open review items, so a change to review_items (new item,
-- resolution, cascade delete) must advance the version / ETag like a change to visits does.
CREATE TRIGGER review_items_monitoring_version
  AFTER INSERT OR UPDATE OR DELETE ON review_items
  FOR EACH STATEMENT EXECUTE FUNCTION monitoring_version_bump();
