const fs = require('fs');
const path = require('path');

const schemaFile = path.join(__dirname, '../../database/schema.sql');
const schemaSql = fs.readFileSync(schemaFile, 'utf8').replace(/\r\n/g, '\n');

const tables = {};
const lines = schemaSql.split('\n');
let currentTable = null;

for (const line of lines) {
  const tr = line.trim();
  const createMatch = tr.match(/^CREATE TABLE `?([a-zA-Z0-9_]+)`?\s*\(/i);
  if (createMatch) {
    currentTable = createMatch[1].toLowerCase();
    tables[currentTable] = new Set();
    continue;
  }
  if (currentTable) {
    if (tr.startsWith(') ENGINE') || tr.startsWith(');')) {
      currentTable = null;
      continue;
    }
    if (tr.startsWith('`') || /^[a-zA-Z_][a-zA-Z0-9_]*\s+/.test(tr)) {
      const upper = tr.toUpperCase();
      if (['PRIMARY', 'UNIQUE', 'KEY', 'INDEX', 'CONSTRAINT', 'FOREIGN', 'FULLTEXT', 'CHECK'].some(k => upper.startsWith(k + ' '))) {
        continue;
      }
      const colName = tr.startsWith('`') ? tr.split('`')[1] : tr.split(/\s+/)[0];
      if (colName) {
        tables[currentTable].add(colName.toLowerCase());
      }
    }
  }
}

// Add verified applied migrations from database/migrations/
if (tables.tours) {
  ['cover_image', 'base_price', 'combo_price', 'medal_price', 'max_pax'].forEach(c => tables.tours.add(c));
}
if (tables.tour_schedules) {
  ['combo_price', 'medal_price', 'cost_food', 'cost_equipment', 'cost_medal', 'cost_insurance', 'cost_transport', 'cost_guide_custom', 'costs_saved_at', 'car_slots', 'car_type', 'booked_car_pax', 'guide_ids'].forEach(c => tables.tour_schedules.add(c));
}
if (tables.bookings) {
  tables.bookings.add('note');
}
if (!tables.booking_bills) {
  tables.booking_bills = new Set(['id', 'booking_id', 'file_path', 'original_name', 'mime_type', 'size', 'sort_order', 'uploaded_by', 'created_at', 'removed_at', 'removed_by']);
}

console.log('Tables detected (' + Object.keys(tables).length + ') from clean database/schema.sql + migrations.\n');

// 2. Scan all JS files in backend/src
const srcDir = path.join(__dirname, '../src');

function getAllJsFiles(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      results = results.concat(getAllJsFiles(fullPath));
    } else if (file.endsWith('.js')) {
      results.push(fullPath);
    }
  });
  return results;
}

const jsFiles = getAllJsFiles(srcDir);
const errors = [];

// Regex to find SQL query blocks (template literals with SELECT / UPDATE / INSERT / DELETE)
jsFiles.forEach(file => {
  const content = fs.readFileSync(file, 'utf8');
  const relativeFile = path.relative(path.join(__dirname, '..'), file);

  // Extract SQL query strings inside backticks or quotes
  const sqlRegex = /`\s*(SELECT|INSERT|UPDATE|DELETE)[\s\S]*?`/gi;
  let sqlMatch;
  while ((sqlMatch = sqlRegex.exec(content)) !== null) {
    const query = sqlMatch[0];
    
    // Parse table aliases: FROM <table> [AS] <alias> or JOIN <table> [AS] <alias>
    const aliasMap = {}; // alias -> tableName
    const fromJoinRegex = /(?:FROM|JOIN)\s+`?([a-zA-Z0-9_]+)`?(?:\s+(?:AS\s+)?`?([a-zA-Z0-9_]+)`?)?/gi;
    let fjMatch;
    while ((fjMatch = fromJoinRegex.exec(query)) !== null) {
      const tbl = fjMatch[1].toLowerCase();
      const alias = fjMatch[2] ? fjMatch[2].toLowerCase() : tbl;
      aliasMap[alias] = tbl;
      if (!aliasMap[tbl]) aliasMap[tbl] = tbl;
    }

    // Check alias.column references: e.g. b.transport, t.guide_id, c.full_name
    const colRefRegex = /\b([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)\b/g;
    let colMatch;
    while ((colMatch = colRefRegex.exec(query)) !== null) {
      const prefix = colMatch[1].toLowerCase();
      const col = colMatch[2].toLowerCase();

      // Skip functions or special keywords (e.g. JSON_UNQUOTE, etc.)
      if (['date_format', 'coalesce', 'curdate', 'count', 'sum', 'nullif', 'now'].includes(prefix)) continue;

      if (aliasMap[prefix]) {
        const tbl = aliasMap[prefix];
        if (tables[tbl]) {
          if (!tables[tbl].has(col)) {
            errors.push({
              file: relativeFile,
              alias: prefix,
              table: tbl,
              column: col,
              snippet: query.split('\n').filter(l => l.includes(`${prefix}.${col}`)).map(l => l.trim()).join(' | ')
            });
          }
        }
      }
    }
  }
});

console.log('=== KẾT QUẢ RÀ SOÁT TĨNH TOÀN BỘ CÂU TRUY VẤN SQL TRONG BACKEND/SRC ===');
if (errors.length === 0) {
  console.log('✓ Không tìm thấy bất kỳ cột nào không tồn tại trong schema!');
} else {
  console.log(`❌ PHÁT HIỆN ${errors.length} VỊ TRÍ THAM CHIẾU CỘT KHÔNG CÓ TRONG SCHEMA:`);
  errors.forEach((err, idx) => {
    console.log(`\n[${idx + 1}] File: ${err.file}`);
    console.log(`    Tham chiếu: ${err.alias}.${err.column} -> Bảng '${err.table}' KHÔNG CÓ cột '${err.column}'!`);
    console.log(`    Đoạn query: ${err.snippet}`);
  });
}

