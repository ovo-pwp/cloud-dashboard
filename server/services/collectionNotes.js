import { pool } from '../db/pool.js'

// 只在首次保存时初始化。现有 detail_note 保留最后一条有效反馈，事件表还保存清空记录和承诺变更。
async function historyExists(client) {
  const { rows } = await client.query("SELECT to_regclass('detail_note_history') IS NOT NULL AS present")
  return rows[0].present
}

async function ensureHistory(client) {
  if (await historyExists(client)) return
  await client.query("SELECT pg_advisory_xact_lock(hashtext('detail_note_history:setup'))")
  await client.query(`
    CREATE TABLE IF NOT EXISTS detail_note_history (
      id bigserial PRIMARY KEY,
      biz_type text NOT NULL,
      doc_no text NOT NULL,
      note text,
      promised_date date,
      updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      updated_by text
    );
    CREATE INDEX IF NOT EXISTS idx_detail_note_history_doc
      ON detail_note_history (biz_type, doc_no, id DESC)
  `)
}

export async function withCollectionSnapshot(reader) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const result = await reader(client, await historyExists(client))
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

const eventColumns = `note, to_char(promised_date, 'YYYY-MM-DD') AS "promisedDate",
                      updated_at AS "updatedAt", updated_by AS "updatedBy"`

export async function readNoteHistory(bizType, docNo) {
  return withCollectionSnapshot(async (client, historyEnabled) => {
    const params = [bizType, docNo]
    const { rows } = await client.query(
      `SELECT note, updated_at AS "updatedAt", updated_by AS "updatedBy"
         FROM detail_note WHERE biz_type = $1 AND doc_no = $2`, params)
    const records = historyEnabled ? (await client.query(
      `SELECT ${eventColumns} FROM detail_note_history WHERE biz_type = $1 AND doc_no = $2
        ORDER BY id DESC`, params)).rows : []
    // 既有存量或由未升级的客户端保存的反馈也必须可见。
    if (rows.length && rows[0].note !== records[0]?.note) {
      records.unshift({ ...rows[0], promisedDate: records[0]?.promisedDate ?? null })
    }
    return { records, historyEnabled }
  })
}

export function isPromiseDate(value) {
  if (value === null) return true
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(value + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export async function saveCollectionNote({ bizType, docNo, note, promisedDate, expectedUpdatedAt, expectedPromisedDate }, user) {
  const client = await pool.connect()
  const params = [bizType, docNo]
  try {
    await client.query('BEGIN')
    await ensureHistory(client)
    // 没有旧记录的首次填写也需要串行，避免两个写入同时读到空白。
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', params)
    const current = (await client.query(
      `SELECT note, updated_at AS "updatedAt", updated_by AS "updatedBy"
         FROM detail_note WHERE biz_type = $1 AND doc_no = $2 FOR UPDATE`, params)).rows[0]
    const last = (await client.query(
      `SELECT ${eventColumns} FROM detail_note_history WHERE biz_type = $1 AND doc_no = $2
        ORDER BY id DESC LIMIT 1`, params)).rows[0]
    const previousDate = last?.promisedDate ?? null
    const previousText = current?.note ?? null
    if ((expectedUpdatedAt !== undefined && expectedUpdatedAt !== (current?.updatedAt?.toISOString() ?? null)) ||
        (expectedPromisedDate !== undefined && expectedPromisedDate !== previousDate)) {
      await client.query('ROLLBACK')
      return { conflict: true }
    }

    const value = note === undefined ? previousText : (note?.trim() ? note : null)
    const newDate = promisedDate === undefined ? previousDate : promisedDate
    let saved = current
    if (previousText !== value || newDate !== previousDate) {
      if (current && last?.note !== previousText) {
        await client.query(
          `INSERT INTO detail_note_history (biz_type, doc_no, note, promised_date, updated_at, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [...params, previousText, previousDate, current.updatedAt, current.updatedBy])
      }
      if (value !== previousText) {
        if (value === null) {
          await client.query('DELETE FROM detail_note WHERE biz_type = $1 AND doc_no = $2', params)
          saved = null
        } else {
          saved = (await client.query(
            `INSERT INTO detail_note (biz_type, doc_no, note, updated_by, updated_at)
             VALUES ($1, $2, $3, $4, clock_timestamp())
             ON CONFLICT (biz_type, doc_no) DO UPDATE SET note = EXCLUDED.note,
               updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
             RETURNING updated_at AS "updatedAt", updated_by AS "updatedBy"`,
            [...params, value, user])).rows[0]
        }
      }
      await client.query(
        `INSERT INTO detail_note_history (biz_type, doc_no, note, promised_date, updated_by)
         VALUES ($1, $2, $3, $4, $5)`, [...params, value, newDate, user])
    }
    await client.query('COMMIT')
    return { ok: true, bizType, docNo, note: value, promisedDate: newDate,
      updatedAt: saved?.updatedAt ?? null, updatedBy: saved?.updatedBy ?? null }
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}
