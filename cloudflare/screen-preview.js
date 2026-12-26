'use strict';

const demoAccountKey = 'salesinfo.proposal.account';
const demoRoles = {
  member: ['영업담당자', '내 업무 수정 · 견적 승인 요청'],
  manager: ['영업매니저', '팀 업무 배정 · 견적 승인 및 반려'],
  admin: ['운영 관리자', '팀 업무 관리 · 기준정보 설정 · 회의 확정'],
};
const demoName = name => name.replace(/^\[샘플\]\s*/, '');

// Native downloads may omit the initiating client ID. Fetch from this tab so
// exports and their audit entries use the account visible in the picker.
document.addEventListener('click', async event => {
  const link = event.target.closest('a[download][href^="/api/"]');
  if (!link) return;
  event.preventDefault();
  if (link.hasAttribute('aria-busy')) return;
  link.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch(link.href, { cache: 'no-store' });
    if (!response.ok) throw new Error((await response.json()).error);
    const filename = link.download || response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1];
    downloadFile(await response.blob(), filename);
  } catch (error) {
    notify(error.message || '파일을 내려받지 못했습니다.', 'error');
  } finally {
    link.removeAttribute('aria-busy');
  }
});

function renderDemoAccounts(user, members) {
  const picker = document.querySelector('#demo-account');
  const hint = document.querySelector('#demo-permissions');
  if (!user) {
    picker.replaceChildren(new Option('계정 선택', ''), new Option('기본 계정으로 열기', 'default'));
    picker.onchange = () => {
      if (!picker.value) return;
      sessionStorage.removeItem(demoAccountKey);
      location.reload();
    };
    hint.textContent = '';
    picker.disabled = false;
    return;
  }
  configureDemoPicker(picker, user, members);
  hint.textContent = demoRoles[user.role][1];

  // Consume the handoff once. No draft, action or permission is carried across users.
  const record = history.state?.demoRecord;
  if (record) {
    const { demoRecord, ...state } = history.state;
    history.replaceState(state, '');
    if (record.account === user.id && record.route === currentRoute() && canOpenWorkspaceMenu(record.route, user)) {
      queueMicrotask(() => restoreDemoRecord(record));
    }
  }
}

function restoreDemoRecord({kind, id}) {
  if (typeof id !== 'string' || dialog.open) return;
  if (Object.hasOwn(recordTypes, kind)) showRecord(kind, id);
  else if (kind === 'quote') showQuote(id);
  else if (kind === 'followup') showFollowup(id);
  else if (kind === 'contract') showContract(id);
  else if (kind === 'visit') showPackVisit(id);
  if (!dialog.open) notify('전환한 계정에서 이 기록을 열 수 없습니다.');
}

// The page picker is outside the active modal. Keep the viewer separate from
// the assigned owner, and always re-read the record through the new workspace.
function addDemoRecordPicker(kind, id) {
  const bar = document.createElement('div');
  bar.className = 'demo-record-account';
  const label = document.createElement('label');
  label.htmlFor = 'demo-record-picker';
  label.textContent = '계정 전환';
  const picker = document.createElement('select');
  picker.id = label.htmlFor;
  picker.className = 'select';
  const hint = document.createElement('small');
  hint.id = 'demo-record-hint';
  hint.textContent = '선택한 계정으로 이 기록을 다시 엽니다.';
  picker.setAttribute('aria-describedby', hint.id);
  configureDemoPicker(picker, data.user, data.members, {kind, id});
  bar.append(label, picker, hint);
  dialog.querySelector('.dialog-body').prepend(bar);
}

function configureDemoPicker(picker, user, members, record = null) {
  const groups = [];
  for (const [role, [label, description]] of Object.entries(demoRoles)) {
    const group = document.createElement('optgroup');
    group.label = label + ' · ' + description;
    for (const person of members.filter(person => person.role === role)) {
      const name = demoName(person.name);
      group.append(new Option(role === 'admin' ? name : `${label} · ${name}`, person.id));
    }
    if (group.children.length) groups.push(group);
  }
  picker.replaceChildren(...groups);
  picker.value = user.id;
  picker.disabled = false;
  picker.onchange = () => {
    const next = members.find(person => person.id === picker.value);
    picker.value = user.id;
    if (!next || next.id === user.id) return;
    if (document.querySelector('[data-pending], a[download][aria-busy="true"]')) {
      notify('처리가 끝난 뒤 계정을 전환해 주세요.');
      return;
    }
    afterDraftCheck(document, () => {
      const route = currentRoute();
      const allowed = canOpenWorkspaceMenu(route, next);
      // Drop per-user list filters (including #followups?owner=...) on every switch.
      const state = allowed && record ? {demoRecord: {...record, route, account: next.id}} : null;
      try {
        sessionStorage.setItem(demoAccountKey, next.id);
      } catch {
        notify('브라우저의 사이트 저장을 허용한 후 다시 전환해 주세요.', 'error');
        return;
      }
      history.replaceState(state, '', allowed ? '#' + route : '#overview');
      picker.disabled = true;
      location.reload();
    });
  };
}

async function startScreenPreview() {
  const main = document.querySelector('main');
  const status = document.createElement('p');
  status.className = 'page-status';
  status.setAttribute('role', 'status');
  status.textContent = '이 브라우저의 시안 데이터를 준비하는 중입니다.';
  main.replaceChildren(status);

  try {
    const uiVersion = new URL(document.currentScript.src).search;
    const workerUrl = new URL(document.currentScript.dataset.worker || '/screen-demo-service.js', location.origin).href;
    const workers = navigator.serviceWorker;
    const account = sessionStorage.getItem(demoAccountKey);
    workers.addEventListener('message', event => {
      if (event.data === 'salesinfo:demo-account' && event.source === workers.controller && event.ports[0]) {
        event.ports[0].postMessage(account);
      }
    });
    await workers.register(workerUrl, { updateViaCache: 'none' });
    // An earlier preview can still control this tab while the new worker activates.
    if (workers.controller?.scriptURL !== workerUrl) {
      await new Promise((resolve, reject) => {
        const listener = () => {
          if (workers.controller?.scriptURL !== workerUrl) return;
          clearTimeout(timeout);
          workers.removeEventListener('controllerchange', listener);
          resolve();
        };
        const timeout = setTimeout(() => {
          workers.removeEventListener('controllerchange', listener);
          reject(new Error('시안 저장소 연결 시간 초과'));
        }, 15000);
        workers.addEventListener('controllerchange', listener);
        listener();
      });
    }
    if (['#login', '#signup', '#signup-pending'].includes(location.hash.split('?')[0])) {
      history.replaceState(null, '', '#overview');
    }
    const app = document.createElement('script');
    app.src = '/app.js' + uiVersion;
    document.head.append(app);
  } catch {
    status.textContent = '시안은 이 브라우저에 데이터를 저장합니다. 일반 창에서 사이트 데이터 저장을 허용한 뒤 새로고침해 주세요. 저장이 제한된 임시 창에서는 열리지 않을 수 있습니다.';
  }
}

void startScreenPreview();
