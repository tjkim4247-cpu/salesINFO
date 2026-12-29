import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deliveryBackupTables, ecoBackupTables, packLifecycleBackupTables, fieldBackupTables, addressBackupTables, archiveBackupTables, backupFormat, backupTables, catalogBackupTables, catalogClassificationBackupTables, catalogHistoryBackupTables, contactTextBackupTables, followupHistoryBackupTables, legacyBackupTables, meetingArchiveActionsBackupTables, meetingBackupTables, meetingRecordsBackupTables, positionBackupTables, quoteDeliveryBackupTables, quoteRecipientBackupTables, quoteTemplateBackupTables, sharedQuoteTemplateBackupTables, signupBackupTables, staffBackupTables } from '../worker/admin.mjs';
import { openLocalSqlite } from './local-db.mjs';

function validatedTables(backup) {
  const tables = backup?.tables;
  const supportedFormats = new Map([
    [backupFormat, backupTables],
    ['salesinfo-portable-v37', backupTables],
    ['salesinfo-portable-v36', backupTables],
    ['salesinfo-portable-v35', backupTables],
    ['salesinfo-portable-v34', backupTables],
    ['salesinfo-portable-v33', backupTables],
    ['salesinfo-portable-v32',backupTables],
    ['salesinfo-portable-v31', backupTables],
    ['salesinfo-portable-v30', backupTables],
    ['salesinfo-portable-v29', deliveryBackupTables],
    ['salesinfo-portable-v28', deliveryBackupTables],
    ['salesinfo-portable-v27',ecoBackupTables],
    ['salesinfo-portable-v26',packLifecycleBackupTables],
    ['salesinfo-portable-v25', fieldBackupTables],
    ['salesinfo-portable-v24', addressBackupTables],
    ['salesinfo-portable-v23', addressBackupTables],
    ['salesinfo-portable-v22', addressBackupTables],
    ['salesinfo-portable-v21', sharedQuoteTemplateBackupTables],
    ['salesinfo-portable-v20', catalogClassificationBackupTables],
    ['salesinfo-portable-v19', positionBackupTables],
    ['salesinfo-portable-v18', catalogHistoryBackupTables],
    ['salesinfo-portable-v17', catalogBackupTables],
    ['salesinfo-portable-v16', quoteTemplateBackupTables],
    ['salesinfo-portable-v15', quoteDeliveryBackupTables],
    ['salesinfo-portable-v14', quoteDeliveryBackupTables],
    ['salesinfo-portable-v13', quoteDeliveryBackupTables],
    ['salesinfo-portable-v12', quoteRecipientBackupTables],
    ['salesinfo-portable-v11', quoteRecipientBackupTables],
    ['salesinfo-portable-v10', contactTextBackupTables],
    ['salesinfo-portable-v9', contactTextBackupTables],
    ['salesinfo-portable-v8', followupHistoryBackupTables],
    ['salesinfo-portable-v7', meetingArchiveActionsBackupTables],
    ['salesinfo-portable-v6', meetingRecordsBackupTables],
    ['salesinfo-portable-v5', signupBackupTables],
    ['salesinfo-portable-v4', staffBackupTables],
    ['salesinfo-portable-v3', archiveBackupTables],
    ['salesinfo-portable-v2', meetingBackupTables],
    ['salesinfo-portable-v1', legacyBackupTables],
  ]);
  const expected = supportedFormats.get(backup?.format);
  if (!expected || !tables || typeof tables !== 'object' || Object.keys(tables).length !== expected.length || !expected.every(table => Array.isArray(tables[table]))) {
    throw new Error('지원되는 salesINFO 복구 파일인지 확인해 주세요.');
  }
  const sha256 = createHash('sha256').update(JSON.stringify(tables), 'utf8').digest('hex');
  if (sha256 !== backup.sha256) throw new Error('복구 파일의 체크섬이 일치하지 않습니다.');
  const version = Number(backup.format.slice('salesinfo-portable-v'.length));
  const normalized = Object.fromEntries(backupTables.map(table => [table, tables[table] ?? []]));
  if (version < 38) normalized.weekly_meeting_actions = normalized.weekly_meeting_actions.map(row=>withDefaults(row,{separateFrom:''}));
  if (version < 37) normalized.followups = normalized.followups.map(row=>withDefaults(row,{processRef:''}));
  if (version < 36) normalized.pack_parts = normalized.pack_parts.map(({model, ...row}) =>
    ({legacyModel:model, modelItemId:null, ...row}));
  if (version < 35) normalized.followups = normalized.followups.map(row=>withDefaults(row,{visitId:null,visitPlan:0}));
  if (version < 34) normalized.field_visits = normalized.field_visits.map(row=>withDefaults(row,{samplePlanJson:''}));
  if (version<33) {
    const defaults={
      deals:{wonAmount:null},
      activities:{replyResult:'',replyDue:''},
      field_orders:{varianceType:'',varianceNote:''},
      quotes:{previousId:'',rootId:'',revision:1,requestedBy:'',changeReason:'',poReference:'',poDeliveryOn:'',poDue:'',winBasis:''},
      quote_events:{deliveryChannel:'',replyDue:'',replyOwner:''},
      quote_deliveries:{replyDue:'',replyOwner:'',deliveryNote:'',resendOf:''}
    };
    for(const [name,fields] of Object.entries(defaults)) normalized[name]=normalized[name].map(row=>withDefaults(row,fields));
  }
  if (version < 32) normalized.quick_entries = normalized.quick_entries.map(row=>
    withDefaults(row,{sourceTaskId:null,taskAction:'',stageChange:''}));
  if (version < 31) {
    normalized.activities = normalized.activities.map(row=>withDefaults(row,{occurredAt:'',replyDeliveryId:''}));
    normalized.quick_entries = normalized.quick_entries.map(row=>withDefaults(row,{independent:0}));
    for (const name of ['followup_history','meeting_followup_history']) {
      normalized[name] = normalized[name].map(row=>withDefaults(row,{reason:''}));
    }
  }
  if (version < 29) normalized.accounts = normalized.accounts.map(row=>withDefaults(row,{deliverySitesJson:'[]'}));
  if (version < 28) normalized.quotes = normalized.quotes.map(row=>withDefaults(row,{acceptedOn:''}));
  if (version < 26) {
    const demand = {modelInterest:'',monthlyQty:null,launchOn:''};
    normalized.leads = normalized.leads.map(row=>withDefaults(row,{...demand,phone:'',application:''}));
    normalized.field_visits = normalized.field_visits.map(row=>withDefaults(row,{...demand,disposition:'진행',dispositionNote:'',reorderDue:''}));
    normalized.tickets = normalized.tickets.map(row=>withDefaults(row,{fieldOrderId:'',fieldItemCode:'',issueKind:''}));
  }
  if (version < 24) {
    normalized.accounts = normalized.accounts.map(row => withDefaults(row, { postalCode: '', baseAddress: '', addressDetail: '' }));
  }
  if (version === 13) {
    normalized.quote_deliveries = normalized.quote_deliveries.map(row => withDefaults(row, { attachmentPdf: '' }));
  }
  if (version === 13 || version === 14) {
    normalized.quote_deliveries = normalized.quote_deliveries.map(row => withDefaults(row, { subject: '', message: '' }));
  }
  if (version < 23) {
    normalized.quote_deliveries = normalized.quote_deliveries.map(row => withDefaults(row, { templateSnapshot: '' }));
  }
  if (version < 12) {
    normalized.accounts = normalized.accounts.map(row => withDefaults(row, { contactPosition: '', contactPhone: '' }));
    normalized.quotes = normalized.quotes.map(row => withDefaults(row, { recipientDuty: '', recipientPosition: '', recipientPhone: '', recipientEmail: '' }));
  }
  if (version < 11) {
    normalized.contacts = normalized.contacts.map(row => row && !Array.isArray(row) && typeof row === 'object'
      ? { responsibility: '', dutyId: null, position: '', phone: '', memo: '', ...row } : row);
  }
  if (version < 19) {
    normalized.accounts = normalized.accounts.map(row => withDefaults(row, { contactPositionId: null }));
    normalized.contacts = normalized.contacts.map(row => withDefaults(row, { positionId: null }));
  }
  if (version < 20) {
    normalized.catalog_items = normalized.catalog_items.map(row => withDefaults(row, { categoryId: null, unitId: null }));
  }
  if (version < 7) {
    const defaults = version === 6 ? { actionSnapshotId: null } : { evidenceCoverage: 0, actionSnapshotId: null };
    normalized.weekly_meeting_archives = normalized.weekly_meeting_archives.map(row =>
      row && !Array.isArray(row) && typeof row === 'object' ? { ...defaults, ...row } : row);
  }
  return { tables: normalized, version };
}

function withDefaults(row, defaults) {
  return row && !Array.isArray(row) && typeof row === 'object' ? { ...defaults, ...row } : row;
}

export function restoreIntoEmptyDatabase(database, backup) {
  const { tables, version } = validatedTables(backup);
  const counts = {};
  database.exec('BEGIN IMMEDIATE');
  try {
    // Only the unedited defaults from migration 0037 may be present before recovery.
    for (const table of backupTables) {
      if (table === 'quick_templates' && !database.prepare("SELECT 1 FROM quick_templates WHERE historyJson<>'[]' OR version<>1").get()) continue;
      if (database.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) throw new Error('복구 대상은 비어 있어야 합니다.');
    }
    if (version >= 30) database.exec('DELETE FROM quick_templates');
    for (const table of backupTables) {
      if (version < 30 && table === 'quick_templates') {
        counts[table] = database.prepare('SELECT COUNT(*) AS count FROM quick_templates').get().count;
        continue;
      }
      const columns = database.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name);
      const quoted = columns.map(name => `"${name}"`).join(', ');
      const insert = database.prepare(`INSERT INTO ${table} (${quoted}) VALUES (${columns.map(() => '?').join(', ')})`);
      for (const row of tables[table]) {
        if (!row || Array.isArray(row) || Object.keys(row).length !== columns.length || !columns.every(name => Object.hasOwn(row, name) && (row[name] === null || ['string', 'number'].includes(typeof row[name])))) {
          throw new Error(`${table}의 데이터 구조가 백업 버전과 호환되지 않습니다.`);
        }
        insert.run(...columns.map(name => row[name]));
      }
      counts[table] = Number(database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count);
      if (counts[table] !== tables[table].length) throw new Error(`${table}의 복구 개수가 백업과 일치하지 않습니다.`);
    }
    if (version<36) database.exec(readFileSync(new URL('../drizzle/0046_link_pack_models.sql',import.meta.url),'utf8'));
    if (version<35) {
      database.exec(readFileSync(new URL('../drizzle/0044_link_visit_followups.sql',import.meta.url),'utf8'));
      counts.followups = database.prepare('SELECT COUNT(*) AS count FROM followups').get().count;
    }
    if (version<33) {
      database.exec(readFileSync(new URL('../drizzle/0041_quote_history.sql',import.meta.url),'utf8'));
      database.exec("UPDATE activities SET replyResult='부재중·연락 불가' WHERE replyDeliveryId<>'' AND id IN (SELECT id FROM quick_entries WHERE templateName='부재중' OR templateId='missed')");
    }
    if (version === 25) database.exec("UPDATE leads SET phone=COALESCE(NULLIF(leads.phone,''), v.contactPhone),application=COALESCE(NULLIF(leads.application,''),v.purpose) FROM field_visits v WHERE v.leadId=leads.id");
    if (version < 11) {
      database.exec(readFileSync(new URL('../drizzle/0016_link_contact_duties.sql', import.meta.url), 'utf8'));
      counts.contact_duties = database.prepare('SELECT COUNT(*) AS count FROM contact_duties').get().count;
    }
    if (version < 19) {
      database.exec(readFileSync(new URL('../drizzle/0025_link_contact_positions.sql', import.meta.url), 'utf8'));
      counts.contact_positions = database.prepare('SELECT COUNT(*) AS count FROM contact_positions').get().count;
    }
    if (version < 20) {
      database.exec(readFileSync(new URL('../drizzle/0027_link_catalog_classification_masters.sql', import.meta.url), 'utf8'));
      counts.catalog_categories = database.prepare('SELECT COUNT(*) AS count FROM catalog_categories').get().count;
      counts.catalog_units = database.prepare('SELECT COUNT(*) AS count FROM catalog_units').get().count;
    }
    if (database.prepare('PRAGMA foreign_key_check').get()) throw new Error('복구한 레코드의 연결을 확인해 주세요.');
    database.exec('COMMIT');
    return counts;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [source, destination] = process.argv.slice(2);
  try {
    if (!source || !destination) throw new Error('사용법: node scripts/restore.mjs <백업 JSON> <새 SQLite 파일>');
    const backup = JSON.parse(readFileSync(source, 'utf8').replace(/^\uFEFF/, ''));
    validatedTables(backup);
    writeFileSync(destination, '', { flag: 'wx' });
    const database = openLocalSqlite(destination);
    try { console.log(JSON.stringify({ recoveredTables: restoreIntoEmptyDatabase(database, backup) }, null, 2)); }
    finally { database.close(); }
  } catch (error) {
    console.error(error.code === 'EEXIST' ? '기존 파일을 보존했습니다. 새 복구 파일 이름을 지정해 주세요.' : error.message);
    process.exitCode = 1;
  }
}
