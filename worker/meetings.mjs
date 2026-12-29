function mondayOf(day) {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return dayOffset(day, -((weekday + 6) % 7));
}

function meetingWeek(value) {
  const week = calendarDate({ week: value }, 'week', '회의 주', true);
  if (week < '1000-01-01' || week !== mondayOf(week) || week > mondayOf(time().slice(0, 10))) {
    fail(422, '이번 주 또는 이전 주의 월요일을 선택해 주세요.');
  }
  return week;
}

const meetingMinutesQuery = `SELECT notes.weekStart, notes.minutes, notes.updatedAt, notes.version, members.name AS updatedByName
  FROM weekly_meeting_minutes AS notes JOIN members ON members.id = notes.updatedBy WHERE notes.weekStart = ?`;
const meetingArchiveQuery = 'SELECT * FROM weekly_meeting_archives WHERE weekStart = ?';
const meetingEventsQuery = `WITH bounds(weekStart, priorStart, nextStart) AS (VALUES (?, ?, ?)),
  priorArchive AS (
    SELECT weekStart, countsJson, evidenceCoverage FROM weekly_meeting_archives WHERE weekStart = (SELECT priorStart FROM bounds)
  ),
  events AS (
    SELECT date >= (SELECT weekStart FROM bounds) AS selected, id AS recordId, 'leads' AS metric, date AS happened,
      name AS title, company, owner, status AS state, 0 AS amount, source, followUp AS nextDate, note
    FROM leads WHERE date >= (SELECT priorStart FROM bounds) AND date < (SELECT nextStart FROM bounds)
    UNION ALL
    SELECT closedAt >= (SELECT weekStart FROM bounds), deals.id, CASE stage WHEN '수주' THEN 'won' ELSE 'lost' END, closedAt,
      deals.name, accounts.name, deals.owner, stage, COALESCE(deals.wonAmount / 10000.0,(SELECT o.total / 10000.0 FROM field_orders o JOIN field_visits v ON v.id=o.visitId WHERE v.dealId=deals.id), (SELECT r.total / 10000.0 FROM pack_reorders r WHERE r.dealId=deals.id), (SELECT q.total / 10000.0 FROM quotes q JOIN field_visits v ON v.quoteId=q.id WHERE v.dealId=deals.id), amount), NULL, close, outcome
    FROM deals JOIN accounts ON accounts.id = deals.accountId
    WHERE closedAt >= (SELECT priorStart FROM bounds) AND closedAt < (SELECT nextStart FROM bounds)
      AND stage IN ('수주','실주')
  )`;
const meetingCountsQuery = `${meetingEventsQuery},
  liveTotals AS (
    SELECT owner, selected, SUM(metric = 'leads') AS leads, SUM(metric = 'won') AS won, SUM(metric = 'lost') AS lost,
      SUM(CASE WHEN metric = 'won' THEN amount ELSE 0 END) AS wonAmount,
      SUM(CASE WHEN metric = 'lost' THEN amount ELSE 0 END) AS lostAmount
    FROM events GROUP BY owner, selected
  ),
  totals AS (
    SELECT * FROM liveTotals WHERE selected = 1 OR NOT EXISTS (SELECT 1 FROM priorArchive)
    UNION ALL
    SELECT json_extract(row.value, '$.id'), 0, json_extract(row.value, '$.leads'),
      json_extract(row.value, '$.won'), json_extract(row.value, '$.lost'),
      json_extract(row.value, '$.wonAmount'), json_extract(row.value, '$.lostAmount')
    FROM priorArchive, json_each(priorArchive.countsJson) AS row
    WHERE json_extract(row.value, '$.selected') = 1
  )
  SELECT members.id, members.name, members.active, totals.selected, totals.leads, totals.won,
    totals.lost, totals.wonAmount, totals.lostAmount
  FROM members LEFT JOIN totals ON totals.owner = members.id
  WHERE members.active = 1 OR totals.owner IS NOT NULL ORDER BY members.name, members.id, totals.selected`;

export const meetingRecordColumns = 'selected, recordId, metric, happened, title, company, owner, ownerName, state, amount, source, nextDate, note';
const meetingNamedRecords = `events.selected, recordId, metric, happened, title, company, owner, members.name AS ownerName, state, amount, source, nextDate, note`;
export const meetingSampleRecordsQuery = `${meetingEventsQuery}
  SELECT ${meetingNamedRecords} FROM events JOIN members ON members.id = events.owner`;
const meetingEvidenceCte = `${meetingEventsQuery},
  evidence AS (
    SELECT ${meetingNamedRecords} FROM events JOIN members ON members.id = events.owner
    WHERE events.selected = 1 OR NOT EXISTS (SELECT 1 FROM priorArchive)
    UNION ALL
    SELECT 0, recordId, metric, happened, title, company, owner, ownerName, state, amount, source, nextDate, note
    FROM weekly_meeting_records WHERE weekStart = (SELECT weekStart FROM priorArchive) AND selected = 1
  )`;
const meetingReadEvidence = `${meetingEvidenceCte}
  SELECT * FROM evidence WHERE NOT EXISTS (SELECT 1 FROM weekly_meeting_archives WHERE weekStart = ?)
  UNION ALL
  SELECT ${meetingRecordColumns} FROM weekly_meeting_records WHERE weekStart = ?
  ORDER BY happened DESC, recordId`;
const meetingInsertEvidence = `${meetingEvidenceCte}
  INSERT INTO weekly_meeting_records (weekStart, ${meetingRecordColumns})
  SELECT ?, ${meetingRecordColumns} FROM evidence WHERE changes() = 1`;
export const meetingInsertArchiveActions = `INSERT INTO weekly_meeting_archive_actions
    (archiveWeek, actionId, sourceWeek, title, owner, ownerName, due, status, completedAt, note)
  SELECT archive.weekStart, item.id, item.weekStart, item.title, item.owner, members.name, item.due, item.status, item.completedAt, item.note
  FROM weekly_meeting_archives AS archive JOIN weekly_meeting_actions AS item
    ON item.weekStart = archive.weekStart OR (item.weekStart < archive.weekStart AND item.status = '대기')
  JOIN members ON members.id = item.owner
  WHERE archive.weekStart = ? AND archive.actionSnapshotId = ? AND item.createdAt <= archive.finalizedAt`;

const meetingActionSnapshotQuery = `SELECT actionId, sourceWeek, title, ownerName, due, status, completedAt, note
  FROM weekly_meeting_archive_actions WHERE archiveWeek = ? ORDER BY sourceWeek DESC, due, actionId`;

const meetingBounds = week => [week, dayOffset(week, -7), dayOffset(week, 7)];

function meetingReport(week, { rows, minutes, archive, evidence, prior, actions }) {
  const members = new Map();
  for (const { id, name, active, selected, ...metrics } of archive ? JSON.parse(archive.countsJson) : rows) {
    if (!members.has(id)) members.set(id, { id, name, active, selected: null, previous: null });
    if (selected !== null) members.get(id)[selected ? 'selected' : 'previous'] = metrics;
  }
  const coverage = archive?.evidenceCoverage ?? (prior && !(prior.evidenceCoverage & 1) ? 1 : 3);
  const records = [[], []];
  for (const { selected, recordId: id, ...details } of evidence) records[selected].push({ id, ...details });
  return { week, previous: dayOffset(week, -7), weekEnd: dayOffset(week, 6), previousEnd: dayOffset(week, -1),
    members: [...members.values()], minutes: archive ? (archive.minutesJson ? JSON.parse(archive.minutesJson) : null) : minutes,
    archivedActions: archive?.actionSnapshotId ? actions : null,
    finalized: archive ? { at: archive.finalizedAt, by: archive.finalizedByName } : null,
    records: coverage & 1 ? records[1] : null, previousRecords: coverage & 2 ? records[0] : null,
    previousArchived: Boolean(archive || prior) };
}

async function weeklyReport(db, week) {
  const bounds = meetingBounds(week);
  const [archives, counts, notes, evidence, prior, actions] = await db.batch([
    statement(db, meetingArchiveQuery, [week]),
    statement(db, `SELECT * FROM (${meetingCountsQuery}) WHERE NOT EXISTS (SELECT 1 FROM weekly_meeting_archives WHERE weekStart = ?)`,
      [...bounds, week]),
    statement(db, meetingMinutesQuery, [week]),
    statement(db, meetingReadEvidence, [...bounds, week, week]),
    statement(db, 'SELECT evidenceCoverage FROM weekly_meeting_archives WHERE weekStart = ?', [bounds[1]]),
    statement(db, meetingActionSnapshotQuery, [week]),
  ]);
  return meetingReport(week, { rows: counts.results, minutes: notes.results[0] ?? null, archive: archives.results[0], evidence: evidence.results, prior: prior.results[0], actions: actions.results });
}

function minutesVersion(version) {
  if (!Number.isSafeInteger(version) || version < 0) fail(422, '회의록 버전을 확인해 주세요.');
  return version;
}

async function finalizeMeeting(db, user, week, version) {
  if (user.role !== 'admin') fail(403, '관리자만 주간 영업회의를 확정할 수 있습니다.');
  const bounds = meetingBounds(week);
  const actionSnapshotId = idFor('WS');
  const [saved, , , archives, evidence, actions] = await db.batch([
    statement(db, `INSERT INTO weekly_meeting_archives (weekStart, finalizedAt, finalizedBy, finalizedByName, countsJson, minutesJson, evidenceCoverage, actionSnapshotId)
      SELECT ?, ?, ?, ?,
        (SELECT json_group_array(json_object('id', id, 'name', name, 'active', active, 'selected', selected,
          'leads', leads, 'won', won, 'lost', lost, 'wonAmount', wonAmount, 'lostAmount', lostAmount)) FROM (${meetingCountsQuery})),
        (SELECT json_object('weekStart', weekStart, 'minutes', minutes, 'updatedAt', updatedAt,
          'updatedByName', updatedByName, 'version', version) FROM (${meetingMinutesQuery})),
        1 + COALESCE((SELECT (evidenceCoverage & 1) * 2 FROM weekly_meeting_archives WHERE weekStart = ?), 2), ?
      WHERE COALESCE((SELECT version FROM weekly_meeting_minutes WHERE weekStart = ?), 0) = ?
        AND NOT EXISTS (SELECT 1 FROM weekly_meeting_archives WHERE weekStart = ?)
      ON CONFLICT(weekStart) DO NOTHING`,
    [week, time(), user.id, user.name, ...bounds, week, bounds[1], actionSnapshotId, week, minutesVersion(version), week]),
    statement(db, meetingInsertEvidence, [...bounds, week]),
    statement(db, meetingInsertArchiveActions, [week, actionSnapshotId]),
    statement(db, meetingArchiveQuery, [week]),
    statement(db, `SELECT ${meetingRecordColumns} FROM weekly_meeting_records WHERE weekStart = ? ORDER BY happened DESC, recordId`, [week]),
    statement(db, meetingActionSnapshotQuery, [week]),
  ]);
  const archive = archives.results[0];
  if (!archive) fail(409, '회의록이 변경되었습니다. 최신 회의록을 확인한 뒤 확정해 주세요.');
  return { report: meetingReport(week, { archive, evidence: evidence.results, actions: actions.results }), created: saved.meta.changes === 1 };
}

async function saveMinutes(db, user, week, payload) {
  const minutes = field(payload, 'minutes', '회의록', 6000);
  const version = minutesVersion(payload.version);
  const stamp = time();
  const save = version === 0
    ? statement(db, `INSERT INTO weekly_meeting_minutes (weekStart, minutes, updatedBy, updatedAt)
        SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM weekly_meeting_archives WHERE weekStart = ?)
        ON CONFLICT(weekStart) DO NOTHING`, [week, minutes, user.id, stamp, week])
    : statement(db, `UPDATE weekly_meeting_minutes SET minutes = ?, updatedBy = ?, updatedAt = ?, version = version + 1
        WHERE weekStart = ? AND version = ? AND NOT EXISTS (SELECT 1 FROM weekly_meeting_archives WHERE weekStart = ?)`,
    [minutes, user.id, stamp, week, version, week]);
  const [saved, result, archive] = await db.batch([save,
    statement(db, meetingMinutesQuery, [week]), statement(db, 'SELECT 1 FROM weekly_meeting_archives WHERE weekStart = ?', [week])]);
  if (archive.results.length) fail(409, '확정된 회의록입니다. 확정본을 다시 열어 주세요.');
  if (saved.meta.changes !== 1) fail(409, '다른 사용자가 먼저 저장했습니다. 최신 회의록을 확인해 주세요.');
  return result.results[0];
}

async function weeklyMeetingsApi(request, url, env) {
  const exportFile = url.pathname === '/api/weekly-meetings/export';
  if (!exportFile && url.pathname !== '/api/weekly-meetings') return null;
  if (!env.DB) fail(503, 'CRM 저장소를 연결하는 중입니다.');
  const { user } = await authenticatedActor(request, env);
  if (exportFile) {
    if (request.method !== 'GET') fail(405, '요청 방식을 확인해 주세요.');
    return exportWeeklyMeeting(env.DB, meetingWeek(url.searchParams.get('week')));
  }
  if (request.method === 'GET') {
    const week = url.searchParams.has('week') ? meetingWeek(url.searchParams.get('week')) : mondayOf(time().slice(0, 10));
    return json(await weeklyReport(env.DB, week));
  }
  if (request.method !== 'POST') fail(405, '요청 방식을 확인해 주세요.');
  const payload = await readRequest(request, url.origin);
  const week = meetingWeek(payload.week);
  if (payload.action === 'finalize') return json(await finalizeMeeting(env.DB, user, week, payload.version));
  return json({ minutes: await saveMinutes(env.DB, user, week, payload) });
}
