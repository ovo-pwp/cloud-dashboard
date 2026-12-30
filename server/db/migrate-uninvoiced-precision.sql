-- 对已有数据库只增加可空列。历史快照没有 WPS 原值，不回填或改动旧金额。
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE receivable_detail ADD COLUMN IF NOT EXISTS wps_amount NUMERIC;
COMMIT;
