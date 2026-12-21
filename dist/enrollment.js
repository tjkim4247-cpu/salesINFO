'use strict';

let enrollmentRecords = { domains: [], applications: [] };
const signupStatusLabels = { pending: '승인 대기', approved: '승인', rejected: '거절' };

function enrollmentPage() {
  if (data.user.role !== 'admin') return heading('가입 관리', '관리자 권한이 필요합니다.');
  return heading('가입 관리', '가입을 허용할 회사 이메일 도메인을 등록하고, 이메일 확인을 마친 신청을 검토하세요.',
    action('enrollment-add-domain', '회사 도메인 등록', 'primary')) +
    '<div id="enrollment-records" aria-live="polite"><p class="empty">가입 관리 기록을 불러오는 중입니다.</p></div>';
}

function drawEnrollment(view, state) {
  enrollmentRecords = state;
  const domains = state.domains.map(item => [
    recordLink('enrollment-edit-domain', item.domain, item.domain),
    workflowBadge(item.enabled ? '신청 허용' : '신청 중지'), titleDate(item.updatedAt),
  ]);
  const applications = state.applications.map(item => [
    `<strong>${escapeHtml(item.displayName)}</strong><span class="row-sub">${escapeHtml(item.email)}</span>`,
    titleDate(item.submittedAt), workflowBadge(signupStatusLabels[item.status]),
    item.status === 'pending'
      ? action('enrollment-review', '검토', '', item.email)
      : `${titleDate(item.reviewedAt)}<span class="row-sub">${escapeHtml(item.reviewer || '')}</span>`,
  ]);
  view.innerHTML = `<section class="panel enrollment-panel">
    ${panelHead('회사 이메일 도메인', '이메일의 @ 뒤가 등록한 도메인과 일치할 때 가입을 신청할 수 있습니다.')}
    <p class="enrollment-delivery">${workflowBadge(state.emailReady ? '메일 발송 설정 확인' : '메일 발송 설정 대기')}
      ${state.emailReady ? '' : '<a class="button text" href="https://chatgpt.com/sites" target="_blank" rel="noopener">Sites 발송 설정 열기</a>'}</p>
    ${table(['도메인', '상태', '변경 시각'], domains, '등록한 회사 이메일 도메인이 없습니다.')}</section>
    <section class="panel">${panelHead('가입 신청', '신청자가 업무 이메일을 확인한 뒤 목록에 표시됩니다. 승인한 계정은 사용자 관리에서 확인할 수 있습니다.',
    action('enrollment-refresh', '새로고침', 'text'))}
    ${table(['신청자', '이메일 확인 시각', '상태', '처리'], applications, '이메일 확인을 완료한 가입 신청이 없습니다.')}</section>`;
}

async function refreshEnrollment() {
  const view = main.querySelector('#enrollment-records');
  if (!view) return;
  try {
    const state = await api('/api/admin/enrollment');
    if (view.isConnected) drawEnrollment(view, state);
  } catch (error) {
    if (view.isConnected) view.textContent = error.message;
  }
}

function enrollmentForm(actionName, version, fields, submit) {
  return `<form data-enrollment="${actionName}" data-version="${version}">
    <div class="form-grid">${fields}</div><p class="form-error" role="alert"></p>
    <div class="form-end">${action('close', '취소')}<button class="button primary" type="submit">${submit}</button></div>
  </form>`;
}

function enrollmentDomainEditor(domain = null) {
  const fields = [
    field('회사 이메일 도메인', input('domain', domain?.domain, `required maxlength="253"${domain ? ' readonly' : ' placeholder="company.com"'}`), true),
    domain ? field('신규 가입 신청', select('enabled', [{ value: 'yes', label: '허용' }, { value: 'no', label: '중지' }], domain.enabled ? 'yes' : 'no'), true) : '',
  ].join('');
  openDialog(domain ? '회사 도메인 설정' : '회사 도메인 등록', '이메일 주소에서 @ 뒤에 있는 부분을 등록하세요.',
    enrollmentForm(domain ? 'update-domain' : 'add-domain', domain?.version ?? 0, fields, domain ? '저장' : '도메인 등록'));
}

function enrollmentReviewEditor(item) {
  const fields = [
    input('email', item.email, 'type="hidden"'),
    field('승인 시 역할', select('role', ['member', 'manager'].map(role => ({ value: role, label: staffRoleLabels[role] })), 'member'), true),
  ].join('');
  const approval = item.domainEnabled ? enrollmentForm('approve', item.version, fields, '가입 승인')
    : '<p class="form-error">이 도메인의 신규 가입 신청이 중지되어 있습니다.</p>';
  const rejection = `<form class="enrollment-reject" data-enrollment="reject" data-version="${item.version}">
    ${input('email', item.email, 'type="hidden"')}<p class="form-error" role="alert"></p>
    <div class="form-end"><button class="button" type="submit">가입 거절</button></div>
  </form>`;
  openDialog('가입 신청 검토', `${item.displayName} · ${item.email}`, approval + rejection);
}

function handleEnrollmentClick(command, key) {
  if (command === 'enrollment-refresh') refreshEnrollment();
  else if (command === 'enrollment-add-domain') enrollmentDomainEditor();
  else if (command === 'enrollment-edit-domain') {
    const domain = enrollmentRecords.domains.find(item => item.domain === key);
    if (domain) enrollmentDomainEditor(domain);
  } else if (command === 'enrollment-review') {
    const item = enrollmentRecords.applications.find(record => record.email === key);
    if (item?.status === 'pending') enrollmentReviewEditor(item);
  } else return false;
  return true;
}

document.addEventListener('submit', async event => {
  const form = event.target;
  const operation = form.dataset.enrollment;
  if (!operation) return;
  event.preventDefault();
  const buttons = [...dialog.querySelectorAll('button[type="submit"]')];
  if (buttons.some(button => button.disabled)) return;
  const submit = event.submitter || form.querySelector('button[type="submit"]');
  const finish = beginPendingAction(submit, '처리 중…');
  const otherButtons = buttons.filter(button => button !== submit);
  otherButtons.forEach(button => { button.disabled = true; });
  const errorSlot = form.querySelector('.form-error');
  errorSlot.textContent = '';
  const values = Object.fromEntries(new FormData(form));
  try {
    const state = await api('/api/admin/enrollment', { ...values, action: operation,
      enabled: values.enabled === 'yes', version: Number(form.dataset.version) });
    if (form.isConnected) dialog.close();
    const view = main.querySelector('#enrollment-records');
    if (view) drawEnrollment(view, state);
    notify(operation === 'approve' ? '가입을 승인했습니다.' : operation === 'reject' ? '가입을 거절했습니다.' : '도메인 설정을 저장했습니다.', 'success', feedback);
  } catch (error) {
    showActionError(errorSlot, error);
    if (error.status === 409) refreshEnrollment();
  } finally {
    finish();
    otherButtons.forEach(button => { button.disabled = false; });
  }
});
