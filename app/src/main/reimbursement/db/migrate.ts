import { getDb } from './client'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { app } from 'electron'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const MIGRATION_TABLE = 'reimbursement_migrations'

function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`
}

function stripIdentifier(identifier: string): string {
  const trimmed = identifier.trim()
  const first = trimmed[0]
  const last = trimmed[trimmed.length - 1]
  const pairs: Record<string, string> = { '"': '"', "'": "'", '`': '`', '[': ']' }
  return first && pairs[first] === last ? trimmed.slice(1, -1) : trimmed
}

function columnExists(db: any, tableName: string, columnName: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${quoteIdent(tableName)})`).all() as Array<{ name: string }>
  return rows.some((row) => row.name === columnName)
}

function shouldSkipStatement(db: any, statement: string): boolean {
  const cleaned = statement.replace(/--.*$/gm, '').trim()
  const addColumn = cleaned.match(/^ALTER\s+TABLE\s+([^\s]+)\s+ADD\s+COLUMN\s+([^\s(]+)\b/i)
  if (!addColumn) return false
  return columnExists(db, stripIdentifier(addColumn[1]), stripIdentifier(addColumn[2]))
}

// 按语句分割 SQL。朴素的 split(';') 会切坏触发器（CREATE TRIGGER ... BEGIN ... END;）
// 和字符串字面量里的分号，所以这里用一个能识别 引号/注释/BEGIN..END(CASE..END) 块的扫描器。
function splitSqlStatements(sql: string): string[] {
  const statements: string[] = []
  let current = ''
  let inSingle = false      // '...'
  let inDouble = false      // "..."（带引号的标识符）
  let inLineComment = false // -- 到行尾
  let inBlockComment = false // /* ... */
  let blockDepth = 0        // BEGIN..END / CASE..END 嵌套深度，深度>0 时分号不算语句结束

  const isWordChar = (ch: string | undefined) => !!ch && /[A-Za-z0-9_]/.test(ch)

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]
    const next = sql[i + 1]

    if (inLineComment) {
      current += ch
      if (ch === '\n') inLineComment = false
      continue
    }
    if (inBlockComment) {
      current += ch
      if (ch === '*' && next === '/') { current += next; i++; inBlockComment = false }
      continue
    }
    if (inSingle) {
      current += ch
      if (ch === "'") {
        if (next === "'") { current += next; i++ } // '' 转义
        else inSingle = false
      }
      continue
    }
    if (inDouble) {
      current += ch
      if (ch === '"') {
        if (next === '"') { current += next; i++ }
        else inDouble = false
      }
      continue
    }

    if (ch === '-' && next === '-') { inLineComment = true; current += ch; continue }
    if (ch === '/' && next === '*') { inBlockComment = true; current += ch; continue }
    if (ch === "'") { inSingle = true; current += ch; continue }
    if (ch === '"') { inDouble = true; current += ch; continue }

    // 在词边界上识别 BEGIN/CASE/END 关键字，维护块深度
    if (!isWordChar(sql[i - 1])) {
      const m = sql.slice(i).match(/^(begin|case|end)\b/i)
      if (m) {
        const kw = m[1].toLowerCase()
        if (kw === 'begin' || kw === 'case') blockDepth++
        else if (blockDepth > 0) blockDepth-- // end
        current += sql.slice(i, i + m[1].length)
        i += m[1].length - 1
        continue
      }
    }

    if (ch === ';' && blockDepth === 0) {
      const trimmed = current.trim()
      if (trimmed) statements.push(trimmed)
      current = ''
      continue
    }

    current += ch
  }

  const tail = current.trim()
  if (tail) statements.push(tail)
  return statements
}

function executeMigrationSql(db: any, sql: string) {
  const statements = splitSqlStatements(sql)

  for (const statement of statements) {
    if (shouldSkipStatement(db, statement)) continue
    db.exec(`${statement};`)
  }
}

export function runMigrations() {
  const db = getDb()
  
  // Create migrations table if not exists
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${MIGRATION_TABLE} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // Get executed migrations
  const executed = db.prepare(`SELECT name FROM ${MIGRATION_TABLE}`).all() as { name: string }[]
  const executedSet = new Set(executed.map(m => m.name))

  // Get migration files
  // In production, the sql files might not be bundled cleanly unless we copy them or inline them.
  // A robust way for electron is to read from app.getAppPath() or inline them.
  // For simplicity, we'll inline them since we're using vite.
  // But the plan says: electron/main/db/migrations/001_init_payment.sql
  // Let's copy the sql files as assets in vite, or just read them from the dist folder.
  
  const migrationsDir = app.isPackaged
    ? path.join(process.resourcesPath, 'migrations', 'reimbursement')
    : path.join(process.cwd(), 'src', 'main', 'reimbursement', 'db', 'migrations')

  if (!fs.existsSync(migrationsDir)) {
    console.warn('Migrations directory not found:', migrationsDir)
    return
  }

  const files = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort()

  for (const file of files) {
    if (!executedSet.has(file)) {
      console.log(`Executing migration: ${file}`)
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
      const txn = db.transaction(() => {
        executeMigrationSql(db, sql)
        db.prepare(`INSERT INTO ${MIGRATION_TABLE} (name) VALUES (?)`).run(file)
      })
      txn()
    }
  }
}
