const meetingExportMetrics = [
  ['leads', '신규 리드(건)', 1], ['won', '수주(건)', 1], ['lost', '실주(건)', 1],
  ['wonAmount', '수주액(원)', 10_000], ['lostAmount', '실주액(원)', 10_000],
];

function meetingExportSheets(report, archive, actions) {
  const periods = [['selected', '선택 주'], ['previous', '전주']];
  const totals = Object.fromEntries(periods.map(([key]) => [key, Object.fromEntries(meetingExportMetrics.map(([metric]) =>
    [metric, report.members.reduce((sum, member) => sum + (member[key]?.[metric] ?? 0), 0)]))]));
  const values = member => periods.flatMap(([key]) => meetingExportMetrics.map(([metric, , units]) => Math.round((member[key]?.[metric] ?? 0) * units)));
  const recordTypes = { leads: '신규 리드', won: '수주', lost: '실주' };
  const evidence = [[report.records, '선택 주'], [report.previousRecords, '전주']];
  const records = evidence.flatMap(([items, period]) => (items ?? []).map(item => [
    period, recordTypes[item.metric], item.id, item.company, item.title, item.ownerName, item.state,
    xlsxDate(item.happened), item.metric === 'leads' ? null : Math.round(item.amount * 10_000), item.source, xlsxDate(item.nextDate), item.note,
  ]));
  const minutes = report.minutes?.minutes;
  const status = items => items ? `보관됨 · ${items.length}건` : '확정 당시 건별 기록이 저장되지 않았습니다.';
  return [
    {
      name: '담당자별 실적', headers: ['담당자', '확정 당시 계정 상태', ...periods.flatMap(([, label]) => meetingExportMetrics.map(([, metric]) => `${label} ${metric}`))],
      widths: [24, 22, 18, 16, 16, 20, 20, 18, 16, 16, 20, 20],
      rows: [['팀 합계', null, ...values(totals)], ...report.members.map(member => [member.name, member.active ? '활성' : '비활성', ...values(member)])],
    },
    {
      name: '리드·거래', headers: ['집계 기간', '집계 유형', '기록 ID', '고객사', '리드 이름 또는 거래명', '확정 당시 담당자', '확정 당시 상태',
        '접수일 또는 종료일', '거래 금액(원)', '유입 경로', '다음 연락일 또는 예상 마감일', '문의 내용 또는 종료 메모'],
      widths: [12, 14, 39, 25, 40, 24, 20, 24, 19, 16, 26, 68], rows: records, wrap: [11],
    },
    {
      name: '회의록', headers: ['항목', '확정본 내용'], widths: [28, 100], filter: false, wrap: [1],
      heights: { 11: Math.min(360, Math.max(54, (minutes?.split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 50)), 0) ?? 1) * 18)) },
      rows: [
        ['선택 주', `${report.week} ~ ${report.weekEnd}`], ['전주', `${report.previous} ~ ${report.previousEnd}`],
        ['확정 시각(한국 시간)', xlsxDate(report.finalized.at)], ['확정 관리자', report.finalized.by],
        ['회의록 마지막 저장(한국 시간)', xlsxDate(report.minutes?.updatedAt)], ['회의록 작성자', report.minutes?.updatedByName],
        ['선택 주 집계 기록', status(report.records)], ['전주 집계 기록', status(report.previousRecords)],
        ['후속 업무', archive.actionSnapshotId ? status(actions) : '확정 당시 후속 업무가 저장되지 않았습니다.'],
        ['회의록', minutes || '저장된 회의록이 없습니다.'],
      ],
    },
    {
      name: '후속 업무', headers: ['업무 구분', '등록한 회의 주', '업무 ID', '업무명', '확정 당시 담당자', '기한', '확정 당시 상태', '완료 시각', '업무 메모'],
      widths: [15, 18, 40, 44, 24, 17, 21, 24, 66], wrap: [8],
      rows: actions.map(item => [item.sourceWeek === report.week ? '선택 주' : '이월', xlsxDate(item.sourceWeek), item.actionId,
        item.title, item.ownerName, xlsxDate(item.due), item.status, xlsxDate(item.completedAt), item.note]),
    },
  ];
}

async function exportWeeklyMeeting(db, week) {
  const [archives, evidence, tasks] = await db.batch([
    statement(db, meetingArchiveQuery, [week]),
    statement(db, `SELECT ${meetingRecordColumns} FROM weekly_meeting_records WHERE weekStart = ? ORDER BY happened DESC, recordId`, [week]),
    statement(db, `SELECT actionId, sourceWeek, title, ownerName, due, status, completedAt, note
      FROM weekly_meeting_archive_actions WHERE archiveWeek = ? ORDER BY sourceWeek DESC, due, actionId`, [week]),
  ]);
  const archive = archives.results[0];
  if (!archive) fail(409, '확정된 주간 영업회의만 내려받을 수 있습니다.');
  const report = meetingReport(week, { archive, evidence: evidence.results });
  const actions = archive.actionSnapshotId ? tasks.results : [];
  return new Response(makeXlsx(meetingExportSheets(report, archive, actions)), {
    headers: { ...baseHeaders, 'Content-Type': xlsxMime, 'Content-Disposition': `attachment; filename="salesinfo-weekly-${week}.xlsx"` },
  });
}
