'use strict';

let emailLoginMode;
let emailModeLoading;

function emailAccessLink() {
  const parts = location.hash.match(/^#email-(login|signup)=([a-f0-9]{64})$/);
  return parts ? { purpose: parts[1], token: parts[2] } : null;
}

function replaceLoginRoute(hash) {
  if (typeof history.replaceState === 'function') history.replaceState(null, '', hash);
  else location.replace(hash);
}

function fetchEmailMode() {
  if (emailLoginMode || emailModeLoading) return;
  emailModeLoading = api('/api/auth/mode').then(result => { emailLoginMode = result; })
    .catch(() => { emailLoginMode = { email: false, emailOnly: true, unavailable: true }; })
    .finally(() => { emailModeLoading = null; render(); });
}

function emailLoginScreen() {
  fetchEmailMode();
  const link = emailAccessLink();
  const route = currentRoute();
  const verifying = Boolean(link);
  const signup = link?.purpose === 'signup' || route === 'signup';
  const pending = route === 'signup-pending';
  const title = pending ? '가입 신청 접수' : signup ? (verifying ? '가입 이메일 확인' : '회사 이메일로 가입 신청')
    : verifying ? '이메일 로그인 확인' : 'salesINFO 로그인';
  const description = pending ? '이메일 확인이 완료되었습니다. 관리자가 신청을 승인하면 같은 주소로 로그인할 수 있습니다.'
    : signup ? '회사 이메일을 확인한 뒤 관리자가 가입 신청을 검토합니다.'
      : '등록된 업무 이메일로 로그인하세요.';
  const missingSetup = signup && !verifying && emailLoginMode?.email && !emailLoginMode.signup
    ? '가입을 받을 수 있는 회사 도메인이 아직 등록되지 않았습니다.'
    : '인증 메일 발송이 준비되면 이메일 인증을 사용할 수 있습니다.';
  const ready = emailLoginMode?.email && (!signup || verifying || emailLoginMode.signup);
  const form = !emailLoginMode ? '<p class="muted" role="status">로그인 방식을 확인하는 중입니다.</p>'
    : !ready ? `<p class="auth-cue">${emailLoginMode.unavailable ? '인증 서버에 연결할 수 없습니다.' : missingSetup}</p>`
      : `<form data-email-auth="${verifying ? 'verify' : signup ? 'signup' : 'request'}">
          ${verifying ? '<p>메일을 요청한 브라우저에서 계속하세요.</p>'
            : field('이메일 주소', '<input name="email" type="email" autocomplete="email" required maxlength="120" placeholder="name@company.com">')
              + (signup ? field('이름', '<input name="name" autocomplete="name" required maxlength="65">') : '')}
          <p class="form-error" role="alert"></p>
          <button class="button primary" type="submit">${verifying ? (signup ? '확인하고 가입 신청' : '로그인 계속') : signup ? '가입 확인 링크 받기' : '로그인 링크 받기'}</button>
          <p class="auth-cue" role="status"></p>
        </form>`;
  const legacy = emailLoginMode && !emailLoginMode.emailOnly && !verifying && !signup && !pending
    ? '<a class="button" target="_top" href="/signin-with-chatgpt?return_to=/">기존 ChatGPT 로그인</a>' : '';
  const next = verifying ? `<a href="${signup ? '#signup' : '#login'}">새 링크 요청</a>`
    : signup || pending ? '<a href="#login">로그인 화면</a>' : emailLoginMode?.signup ? '<a href="#signup">회사 이메일로 가입 신청</a>' : '';
  return `<section class="auth-panel" aria-labelledby="auth-title">
    <div class="auth-brand"><span class="brand-mark" aria-hidden="true"></span><strong>salesINFO</strong></div>
    <h1 id="auth-title">${title}</h1><p>${description}</p>
    ${pending ? '' : form}
    <div class="auth-links">${legacy}${next}
      ${workspaceState === 'ready' ? '<a href="#overview">영업 현황으로 돌아가기</a>' : ''}</div>
  </section>`;
}

async function signOutEmail() {
  try {
    await api('/api/auth/sign-out', {});
    data.user = null;
    workspaceState = 'signed-out';
    replaceLoginRoute('#login');
    render();
  } catch (error) {
    notify(error.message, 'error');
  }
}

document.addEventListener('submit', async event => {
  const form = event.target;
  const mode = form.dataset.emailAuth;
  if (!mode) return;
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled) return;
  const finish = beginPendingAction(submit, mode === 'verify' ? '확인 중…' : '요청 중…');
  const errorSlot = form.querySelector('.form-error');
  errorSlot.textContent = '';
  try {
    if (mode === 'verify') {
      const result = await api('/api/auth/verify', { token: emailAccessLink()?.token });
      if (result.signup === 'pending') {
        replaceLoginRoute('#signup-pending');
        render();
        return;
      }
      replaceLoginRoute('#overview');
      if (await refreshWorkspace()) notify('이메일로 로그인했습니다.', 'success', feedback);
    } else {
      const signup = mode === 'signup';
      const values = { email: form.elements.email.value.trim() };
      if (signup) values.name = form.elements.name.value.trim();
      await api(signup ? '/api/auth/signup' : '/api/auth/request', values);
      form.querySelector('.auth-cue').textContent = signup
        ? '가입을 신청할 수 있는 이메일이면 확인 링크를 보냅니다. 이 브라우저에서 받은 링크를 열어 주세요.'
        : '등록된 이메일이면 로그인 링크를 보냅니다. 이 브라우저에서 받은 링크를 열어 주세요.';
    }
  } catch (error) {
    showActionError(errorSlot, error);
  } finally {
    finish();
  }
});
