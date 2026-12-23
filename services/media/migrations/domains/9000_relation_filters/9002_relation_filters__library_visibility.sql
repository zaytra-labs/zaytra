-- Usage is independent of library admission, which is enforced in FileRepository.
CREATE OR REPLACE VIEW media.file_usage_filter AS
SELECT f.id AS file_id,
       (SELECT count(*)::integer FROM media.file_back_refs r WHERE r.file_id = f.id) AS count
FROM media.files f;
