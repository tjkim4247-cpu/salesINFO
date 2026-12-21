'use strict';

const staffRoleLabels = { admin: '관리자', manager: '영업관리자', member: '영업사원' };
let staffDirectoryRows = [];

const hasTeamEdit = () => ['admin', 'manager'].includes(data.user?.role);

function staffPage() {
  if (data.user.role !== 'admin') return heading('사용자 관리', '관리자 권한이 필요합니다.');
  return heading('사용자 관리', '업무 이메일로 사용자와 영업 역할을 관리하세요.',
    '<a class="button" href="#enrollment">가입 관리</a>' + action('staff-add', '사용자 등록', 'primary')) +
    `<section class="panel staff-roster">${panelHead('등록된 사용자', '관리자가 등록한 영업 계정입니다.', action('staff-refresh', '목록 새로고침', 'text'))}
      <div id="staff-directory" aria-live="polite"><p class="empty">사용자 목록을 불러오는 중입니다.</p></div></section>
    <div class="dashboard-grid staff-help">
      <section class="panel">${panelHead('로그인 설정', '')}<div id="staff-login-setup" class="staff-login-setup" aria-live="polite"></div></section>
      <section class="panel">${panelHead('역할별 권한', '')}${table(['역할', '가능한 작업'], [
        ['관리자', '사용자·운영 설정, 팀 기록 수정·배정, 견적 승인'],
        ['영업관리자', '팀 기록 수정·배정, 견적 승인·반려'],
        ['영업사원', '팀 영업 기록 조회, 본인 담당 기록 수정, 견적 승인 요청'],
      ])}</section>
    </div>`;
}

function drawStaffDirectory(view, directory) {
  staffDirectoryRows = directory.people;
  const rows = directory.people.map(person => [
    `${recordLink('staff-edit', person.email, person.email)}${person.name ? `<span class="row-sub">${escapeHtml(person.name)}</span>` : ''}`,
    escapeHtml(staffRoleLabels[person.role]), workflowBadge(person.enabled ? (person.linked ? '사용 중' : '첫 로그인 대기') : '사용 중지'),
    titleDate(person.lastSeenAt),
  ]);
  const legacy = directory.legacyCount
    ? `<p class="staff-legacy">환경 설정에서 관리하는 기존 계정이 ${directory.legacyCount}개 있습니다. 같은 이메일을 등록하면 이 화면에서 권한을 관리할 수 있습니다.</p>` : '';
  view.innerHTML = table(['로그인 이메일', '역할', '상태', '최근 접속'], rows, '아직 등록한 영업 사용자가 없습니다.') + legacy;
  const setup = main.querySelector('#staff-login-setup');
  if (!setup) return;
  const { ready, only } = directory.emailLogin;
  setup.innerHTML = `<p>${workflowBadge(ready ? '메일 발송 설정 완료' : '메일 발송 설정 대기')}</p><ol class="staff-steps">
    <li>사용자를 바로 등록하거나 가입 관리에서 직원의 신청을 승인합니다.</li>
    <li>직원이 회사 메일로 받은 일회용 로그인 링크를 엽니다.</li>
    <li>첫 로그인 이후 직원에게 리드와 거래를 배정할 수 있습니다.</li>
    </ol>${only ? '' : '<p class="muted">전환 전에는 Sites 공유 권한과 기존 ChatGPT 로그인도 적용됩니다.</p>'}
    ${ready ? '<a class="button" href="#login">이메일 로그인 열기</a>' : ''}`;
}

async function refreshStaffDirectory() {
  const view = main.querySelector('#staff-directory');
  if (!view) return;
  try {
    const directory = await api('/api/admin/staff');
    if (view.isConnected) drawStaffDirectory(view, directory);
  } catch (error) {
    if (view.isConnected) view.textContent = error.message;
  }
}

function staffEditor(person = null) {
  if (data.user.role !== 'admin') return;
  const fields = [
    field('로그인 이메일', input('email', person?.email, `type="email" required maxlength="120"${person ? ' readonly' : ''}`), true),
    field('역할', select('role', ['member', 'manager'].map(role => ({ value: role, label: staffRoleLabels[role] })), person?.role || 'member')),
    person ? field('접속 상태', select('enabled', [{ value: 'yes', label: '사용 허용' }, { value: 'no', label: '사용 중지' }], person.enabled ? 'yes' : 'no')) : '',
  ].join('');
  const context = person ? '사용 중지하면 CRM 로그인과 신규 담당자 배정이 차단됩니다.' : '직원이 로그인할 업무 이메일을 등록하세요.';
  openDialog(person ? '사용자 권한 수정' : '사용자 등록', context, `<form data-staff-editor data-version="${person?.version ?? 0}">
    <div class="form-grid">${fields}</div><p class="form-error" role="alert"></p><div class="form-end">
    ${action('close', '취소')}<button class="button primary" type="submit">${person ? '권한 저장' : '등록'}</button></div></form>`);
}

function handleStaffClick(command, email) {
  if (command === 'staff-refresh') refreshStaffDirectory();
  else if (command === 'staff-add') staffEditor();
  else if (command === 'staff-edit') {
    const person = staffDirectoryRows.find(row => row.email === email);
    if (person) staffEditor(person);
  } else return false;
  return true;
}

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form.hasAttribute('data-staff-editor')) return;
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled) return;
  const finish = beginPendingAction(submit);
  const errorSlot = form.querySelector('.form-error');
  errorSlot.textContent = '';
  const version = Number(form.dataset.version);
  const values = Object.fromEntries(new FormData(form));
  try {
    const directory = await api('/api/admin/staff', {
      action: version ? 'update' : 'create', version, email: values.email, role: values.role, enabled: values.enabled !== 'no',
    });
    if (form.isConnected) dialog.close();
    const view = main.querySelector('#staff-directory');
    if (view) drawStaffDirectory(view, directory);
    notify(version ? '사용자 권한을 저장했습니다.' : '사용자를 등록했습니다.', 'success', feedback);
  } catch (error) {
    showActionError(errorSlot, error);
    if (error.status === 409) refreshStaffDirectory();
  } finally {
    finish();
  }
});
