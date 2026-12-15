// 单独导入自管事务；联合导入只由最外层提交，避免两张表一新一旧。
export async function withImportTransaction(pool, work, transaction) {
  if (transaction) return work(transaction)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}
