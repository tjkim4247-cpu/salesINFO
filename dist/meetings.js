'use strict';

let selectedMeetingWeek = '';
let visibleMeetingReport = null;
let meetingEvidenceSelection = '';
const minutesDrafts = new Map();
const meetingMetrics = ['leads', 'won', 'lost', 'wonAmount', 'lostAmount'];
const meetingMetricLabels = { leads: '신규 리드', won: '수주', lost: '실주' };

function meetingWeekAction(stamp) {
  return action('meeting-week', '해당 주간회의 보기', 'text', calendarMonday(stamp.slice(0, 10)));
}

function currentMeetingWeek() {
  return calendarMonday(data.date?.slice(0, 10) || day());
}

function weeklyMeetingPage() {
  const current = currentMeetingWeek();
  const week = selectedMeetingWeek || current;
  const previous = main.querySelector('#weekly-meeting-content');
  const loadingHeight = previous?.dataset.week === week ? previous.offsetHeight : 0;
  const controls = [
    `<label class="meeting-date-picker">조회할 주의 날짜 <input type="date" value="${week}" min="1000-01-06"
      max="${data.date?.slice(0, 10) || day()}" data-meeting-date></label>`,
    action('meeting-week', '이전 주', '', shiftCalendarDate(week, -7)),
    week < current ? action('meeting-week', '다음 주', '', shiftCalendarDate(week, 7)) : '',
    week < current ? action('meeting-week', '이번 주로', 'primary', current) : '',
  ].join('');
  return heading('주간 영업회의', '담당자별 실적을 비교하고 회의 결정 사항과 후속 업무를 정리하세요.', controls) +
    (week === current ? packMeetingSummary(week) : '') + `<div id="weekly-meeting-content" data-week="${escapeHtml(week)}"${loadingHeight ? ` style="min-height:${loadingHeight}px"` : ''}><p class="page-status" role="status">주간 실적과 회의록을 불러오는 중입니다.</p></div>`;
}

function meetingStatus(report) {
  if (report.finalized) {
    return `<section class="meeting-state archived-state" aria-label="회의 확정 상태">
      <div>${badge('확정본')}<p>${report.finalized.at.slice(0, 4)}년 ${titleDate(report.finalized.at)} · ${escapeHtml(report.finalized.by)}</p></div>
      <a class="button primary" href="/api/weekly-meetings/export?week=${encodeURIComponent(report.week)}" download>엑셀 다운로드</a>
    </section>`;
  }
  const controls = data.user.role === 'admin' ? action('meeting-finalize', '실적·회의록 확정', 'primary', report.week) : '';
  return `<section class="meeting-state" aria-label="회의 확정 상태">
    <div>${badge('작성 중')}<p>회의가 끝나면 실적과 저장된 회의록을 확정해 보관할 수 있습니다.</p></div>${controls}
  </section>`;
}

function recordsForMeeting(report, period) {
  return period === 'previous' ? report.previousRecords : report.records;
}

function meetingRecordsFrozen(report, period) {
  return Boolean(report.finalized || period === 'previous' && report.previousArchived);
}

function meetingResultsNote(report) {
  if (report.finalized && !report.records && !report.previousRecords) return '이 확정본에는 당시 건별 기록이 저장되지 않았습니다. 보관된 실적과 회의록을 볼 수 있습니다.';
  const unavailable = [!report.records ? '선택 주' : '', !report.previousRecords ? '전주' : ''].filter(Boolean);
  const gap = unavailable.length ? ` ${unavailable.join('와 ')}의 건별 기록은 보관된 자료에 없습니다.` : '';
  return (report.finalized ? '건수를 누르면 확정 시점의 기록을 엽니다.' : '건수를 누르면 집계에 포함된 기록을 엽니다.') + gap;
}

function meetingResults(report) {
  const current = report.week === currentMeetingWeek();
  const selectedLabel = current ? '이번 주' : '선택 주';
  const periods = [
    ['selected', selectedLabel, calendarDateRange(report.week, report.weekEnd)],
    ['previous', '전주', calendarDateRange(report.previous, report.previousEnd)],
  ];
  const totals = Object.fromEntries(periods.map(([key]) => [key, Object.fromEntries(meetingMetrics.map(metric =>
    [metric, report.members.reduce((sum, row) => sum + (row[key]?.[metric] ?? 0), 0)]))]));
  const cells = row => ['leads', 'won', 'lost'].flatMap(kind => periods.map(([key, label], index) => {
    const metrics = row[key];
    const amount = kind === 'leads' ? '' : `<span class="row-sub">${money(metrics?.[`${kind}Amount`] ?? 0)}</span>`;
    const value = `${number.format(metrics?.[kind] ?? 0)}건`;
    const detail = recordsForMeeting(report, key)?.length && metrics?.[kind]
      ? `<button type="button" class="row-link" data-action="meeting-records" data-id="${escapeHtml(`${key}|${kind}|${row.id || ''}`)}" aria-label="${escapeHtml(`${label} ${row.name || '팀 합계'} ${meetingMetricLabels[kind]} ${value} 근거 보기`)}">${value}</button>`
      : `<strong>${value}</strong>`;
    return `<td class="${index ? 'meeting-previous' : 'meeting-selected'}">${detail}${amount}</td>`;
  })).join('');
  const rows = report.members.map(row =>
    `<tr><th scope="row">${escapeHtml(row.name)}${row.active ? '' : '<span class="row-sub">비활성</span>'}</th>${cells(row)}</tr>`).join('');
  const dates = periods.map(([, label, range]) => `<span><strong>${label}</strong> ${range}</span>`).join('');
  return `<section class="panel meeting-results">
    ${panelHead('담당자별 영업 실적', '리드는 접수일, 수주·실주는 거래 종료일을 기준으로 집계합니다.')}
    <div class="meeting-dates">${dates}<span>월요일–일요일 · 한국 시간</span></div>
    <div class="table-scroll"><table aria-label="담당자별 신규 리드·수주·실주 주간 비교">
      <colgroup span="1"></colgroup><colgroup span="2"></colgroup><colgroup span="2"></colgroup><colgroup span="2"></colgroup>
      <thead><tr><th scope="col" rowspan="2">담당자</th><th scope="colgroup" colspan="2">신규 리드</th><th scope="colgroup" colspan="2">수주</th><th scope="colgroup" colspan="2">실주</th></tr>
      <tr>${['leads', 'won', 'lost'].map(() => periods.map(([, label], index) => `<th scope="col" class="${index ? 'meeting-previous' : 'meeting-selected'}">${label}</th>`).join('')).join('')}</tr></thead>
      <tbody><tr class="meeting-total"><th scope="row">팀 합계</th>${cells(totals)}</tr>${rows}</tbody>
    </table></div>
    <p class="meeting-footnote">${meetingResultsNote(report)}</p>
  </section>`;
}

function meetingMinutes(report) {
  const notes = report.minutes;
  const draft = minutesDrafts.get(report.week);
  const info = notes ? `마지막 저장 · ${shortDate(notes.updatedAt)} · ${notes.updatedByName}` : '공용 회의록';
  if (report.finalized) {
    const unwritten = draft?.minutes && draft.minutes !== notes?.minutes
      ? `<details class="meeting-draft"><summary>이 탭에 남아 있는 미저장 초안 보기</summary><p class="meeting-saved-notes">${escapeHtml(draft.minutes)}</p></details>` : '';
    return `<section class="panel meeting-notes">${panelHead('확정 회의록', escapeHtml(info))}
      <p class="meeting-archived-notes">${escapeHtml(notes?.minutes || '확정 당시 회의록 내용이 비어 있었습니다.')}</p>${unwritten}</section>`;
  }
  return `<section class="panel meeting-notes">
    ${panelHead('회의록', escapeHtml(info))}
    <form data-meeting-minutes data-week="${report.week}" data-version="${draft?.version ?? notes?.version ?? 0}">
      ${field('논의 내용과 결정 사항', `<textarea name="minutes" maxlength="6000" rows="7" placeholder="주요 논의, 결정 사항, 다음 회의에서 확인할 내용을 기록하세요.">${escapeHtml(draft?.minutes ?? notes?.minutes ?? '')}</textarea>`)}
      <div class="form-error" role="alert"></div>
      <div class="form-end"><div class="action-feedback" data-form-feedback role="status"></div><button class="button primary" type="submit">회의록 저장</button></div>
    </form>
  </section>`;
}

function meetingFollowups(week) {
  const linked = data.followups.filter(item => item.targetKind === 'meeting');
  const visible = linked.filter(item => item.targetId === week ? item.status !== '취소' : item.targetId < week && item.status === '대기');
  const cancelled = linked.filter(item => item.targetId === week && item.status === '취소');
  const columns = ['업무명', '담당자', '기한', '상태'];
  const rows = items => items.map(item => [
    recordLink('followup', item.id, item.title) + (item.targetId === week ? '' : `<span class="row-sub">${titleDate(item.targetId)} 주에서 이월</span>`),
    escapeHtml(ownerName(item.owner)), titleDate(item.due), badge(taskLabel(item)),
  ]);
  return `<section class="panel meeting-followups">
    ${panelHead('회의 후속 업무', '선택 주 업무와 이전 회의의 미완료 업무', action('new-followup', '업무 추가', 'primary', `meeting|${week}`))}
    ${table(columns, rows(visible), '등록된 회의 후속 업무가 없습니다.')}
    ${cancelled.length ? `<details class="meeting-cancelled"><summary>취소된 업무 ${cancelled.length}건</summary>${table(columns, rows(cancelled))}</details>` : ''}
  </section>`;
}

function drawWeeklyMeeting(host, report) {
  visibleMeetingReport = report;
  host.innerHTML = `${meetingStatus(report)}${meetingResults(report)}<div class="meeting-workspace">${meetingMinutes(report)}${meetingFollowups(report.week)}</div>`;
  rememberForms(host);
}

function showMeetingRecords(selection) {
  const report = visibleMeetingReport;
  if (!report || currentRoute() !== 'weekly') return;
  const [period, metric, ...ownerParts] = selection.split('|');
  const owner = ownerParts.join('|');
  const items = recordsForMeeting(report, period);
  if (!items) return;
  meetingEvidenceSelection = selection;
  const isLead = metric === 'leads';
  const frozen = meetingRecordsFrozen(report, period);
  const records = items.filter(item => item.metric === metric && (!owner || item.owner === owner));
  const rows = records.map(item => [
    (frozen ? recordLink('meeting-snapshot', `${period}|${item.id}`, item.title) : recordLink(isLead ? 'lead' : 'deal', item.id, item.title)) +
      `<span class="row-sub">${escapeHtml(item.company)}</span>`,
    escapeHtml(item.ownerName), badge(item.state), titleDate(item.happened),
    ...(isLead ? [] : [money(item.amount)]),
  ]);
  const range = period === 'previous' ? calendarDateRange(report.previous, report.previousEnd) : calendarDateRange(report.week, report.weekEnd);
  openDialog(`${meetingMetricLabels[metric]} ${number.format(records.length)}건`,
    `${owner ? records[0]?.ownerName || ownerName(owner) : '팀 합계'} · ${range}${frozen ? ' · 확정 기록' : ''}`,
    table([isLead ? '리드' : '거래', '담당자', '상태', isLead ? '접수일' : '종료일', ...(isLead ? [] : ['거래 금액'])], rows));
}

function showMeetingSnapshot(selection) {
  if (!visibleMeetingReport || currentRoute() !== 'weekly') return;
  const [period, id] = selection.split('|');
  const item = recordsForMeeting(visibleMeetingReport, period)?.find(record => record.id === id);
  if (!item || !meetingRecordsFrozen(visibleMeetingReport, period)) return;
  const isLead = item.metric === 'leads';
  const kind = isLead ? 'lead' : 'deal';
  const details = facts([
    ['고객사', item.company], ['당시 담당자', item.ownerName], [isLead ? '당시 리드 상태' : '당시 거래 단계', item.state],
    [isLead ? '접수일' : '종료일', fullDate(item.happened)],
    ...(isLead ? [['유입 경로', item.source], ['다음 연락일', fullDate(item.nextDate)], ['문의 내용', item.note]]
      : [['거래 금액', money(item.amount)], ['예상 마감일', fullDate(item.nextDate)], ['종료 메모', item.note]]),
  ]);
  const current = getRecord(kind, id) ? recordLink(kind, id, isLead ? '현재 리드 보기' : '현재 거래 보기') : '';
  openDialog(item.title, `확정 당시 ${isLead ? '리드' : '거래'} · ${shortId(item.id)}`,
    `${details}<div class="form-end">${action('meeting-records', '집계 목록으로', '', meetingEvidenceSelection)}${current}</div>`);
}

async function loadWeeklyMeeting() {
  const host = main.querySelector('#weekly-meeting-content');
  if (!host || host.dataset.loading) return;
  const week = selectedMeetingWeek || currentMeetingWeek();
  host.dataset.loading = 'true';
  try {
    const report = await api(`/api/weekly-meetings?week=${encodeURIComponent(week)}`);
    if (host.isConnected) drawWeeklyMeeting(host, report);
  } catch (error) {
    if (host.isConnected) host.innerHTML = `<section class="panel meeting-load-error" role="alert"><p>${escapeHtml(error.message)}</p>${action('meeting-retry', '다시 불러오기')}</section>`;
  } finally {
    host.style.removeProperty('min-height');
    delete host.dataset.loading;
  }
}

function handleMeetingClick(command, week) {
  if (command === 'meeting-records') {
    showMeetingRecords(week);
    return true;
  }
  if (command === 'meeting-snapshot') {
    showMeetingSnapshot(week);
    return true;
  }
  if (command === 'meeting-retry') {
    loadWeeklyMeeting();
    return true;
  }
  if (command === 'meeting-finalize') {
    openMeetingFinalization(week);
    return true;
  }
  if (command !== 'meeting-week') return false;
  afterDraftCheck(document, () => {
    selectedMeetingWeek = week;
    if (dialog.open) dialog.close();
    if (currentRoute() !== 'weekly') location.hash = 'weekly';
    else {
      render();
      main.focus({ preventScroll: true });
    }
  });
  return true;
}

function openMeetingFinalization(week) {
  const notes = main.querySelector('form[data-meeting-minutes]');
  if (!notes || notes.dataset.week !== week) return;
  const save = notes.querySelector('[type="submit"]');
  if (minutesDrafts.has(week) || save.disabled) {
    notify('회의록을 저장한 뒤 확정해 주세요.');
    notes.elements.minutes.focus();
    return;
  }
  const version = escapeHtml(notes.dataset.version);
  const noteState = notes.elements.minutes.value ? '' : '<p class="panel-caption">저장된 회의록 내용이 비어 있습니다.</p>';
  openDialog('주간 영업회의 확정', calendarDateRange(week, shiftCalendarDate(week, 6)),
    `<form data-meeting-finalize data-week="${week}" data-version="${version}">
      <p>지금 집계한 실적, 확인할 수 있는 건별 기록과 저장된 회의록을 함께 보관합니다. 확정 후에는 당시 기록을 읽기 전용으로 열 수 있습니다.</p>
      ${noteState}
      <p class="form-error" role="alert"></p>
      <div class="form-end">${action('close', '돌아가기')}<button class="button primary" type="submit">확정하여 보관</button></div>
    </form>`);
}

async function submitMeetingFinalization(form) {
  const button = form.querySelector('[type="submit"]');
  if (button.disabled) return;
  const week = form.dataset.week;
  const errorSlot = form.querySelector('.form-error');
  const finish = beginPendingAction(button, '확정 중…');
  errorSlot.textContent = '';
  try {
    const { report, created } = await api('/api/weekly-meetings', { action: 'finalize', week, version: Number(form.dataset.version) });
    if (form.isConnected) dialog.close();
    if (currentRoute() === 'weekly' && (selectedMeetingWeek || currentMeetingWeek()) === week) {
      drawWeeklyMeeting(main.querySelector('#weekly-meeting-content'), report);
    }
    notify(created ? '주간 실적과 회의록을 확정했습니다.' : '보관된 확정본을 불러왔습니다.', 'success', feedback);
  } catch (error) {
    showActionError(errorSlot, error);
    if (error.status === 409) {
      const reload = document.createElement('button');
      reload.type = 'button';
      reload.className = 'button text';
      reload.textContent = '최신 회의록 열기';
      reload.addEventListener('click', () => {
        dialog.close();
        loadWeeklyMeeting();
      });
      errorSlot.append(' ', reload);
      finish();
      button.disabled = true;
      return;
    }
  }
  finish();
}

document.addEventListener('change', event => {
  const control = event.target;
  if (!control.hasAttribute('data-meeting-date') || !control.value || !control.reportValidity()) return;
  const selected = calendarMonday(control.value);
  control.value = selectedMeetingWeek || currentMeetingWeek();
  handleMeetingClick('meeting-week', selected);
});

document.addEventListener('input', event => {
  const form = event.target.form;
  if (!form?.hasAttribute('data-meeting-minutes')) return;
  minutesDrafts.set(form.dataset.week, { minutes: event.target.value, version: Number(form.dataset.version) });
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (form.hasAttribute('data-meeting-finalize')) {
    event.preventDefault();
    await submitMeetingFinalization(form);
    return;
  }
  if (!form.hasAttribute('data-meeting-minutes')) return;
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled) return;
  const input = form.elements.minutes;
  const errorSlot = form.querySelector('.form-error');
  const week = form.dataset.week;
  const version = Number(form.dataset.version);
  const minutes = input.value;
  const finish = beginPendingAction(submit);
  input.readOnly = true;
  errorSlot.textContent = '';
  try {
    const result = await api('/api/weekly-meetings', { week, version, minutes });
    const draft = minutesDrafts.get(week);
    if (draft?.version === version && draft.minutes === minutes) minutesDrafts.delete(week);
    if (form.isConnected) {
      form.dataset.version = result.minutes.version;
      input.value = result.minutes.minutes;
      rememberForm(form);
      form.closest('.panel').querySelector('.panel-caption').textContent =
        `마지막 저장 · ${shortDate(result.minutes.updatedAt)} · ${result.minutes.updatedByName}`;
      notify('회의록을 저장했습니다.', 'success', form.querySelector('[data-form-feedback]'));
    } else {
      notify('회의록을 저장했습니다.', 'success', feedback);
    }
  } catch (error) {
    showActionError(errorSlot, error);
    if (!form.isConnected) return;
    if (error.status === 409) {
      const reload = document.createElement('button');
      reload.type = 'button';
      reload.className = 'button text';
      reload.textContent = '서버 회의록 확인';
      reload.addEventListener('click', async () => {
        try {
          const latest = await api(`/api/weekly-meetings?week=${encodeURIComponent(week)}`);
          if (!form.isConnected) return;
          if (latest.finalized) {
            drawWeeklyMeeting(main.querySelector('#weekly-meeting-content'), latest);
            return;
          }
          const saved = latest.minutes;
          errorSlot.innerHTML = `<p>서버에 저장된 회의록을 확인한 뒤 입력 중인 내용과 합쳐 저장할 수 있습니다.</p><pre class="meeting-saved-notes">${escapeHtml(saved?.minutes || '저장된 내용 없음')}</pre>`;
          form.dataset.version = saved?.version ?? 0;
          minutesDrafts.set(week, { minutes: input.value, version: Number(form.dataset.version) });
        } catch (readError) {
          errorSlot.append(document.createTextNode(` ${readError.message}`));
        }
      });
      errorSlot.append(' ', reload);
    }
  } finally {
    finish();
    input.readOnly = false;
  }
});
