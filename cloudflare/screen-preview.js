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
  hint.textContent = demoRoles[user.role][1];
  picker.onchange = () => {
    const next = members.find(person => person.id === picker.value);
    picker.value = user.id;
    if (!next || next.id === user.id) return;
    if (document.querySelector('[data-pending], a[download][aria-busy="true"]')) {
      notify('처리가 끝난 뒤 계정을 전환해 주세요.');
      return;
    }
    afterDraftCheck(document, () => {
      sessionStorage.setItem(demoAccountKey, next.id);
      // Start with fresh filters, dialogs and permissions, keeping an accessible work screen.
      if (!canOpenWorkspaceMenu(currentRoute(), next)) history.replaceState(null, '', '#overview');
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
    app.src = '/app.js';
    document.head.append(app);
  } catch {
    status.textContent = '브라우저 저장소를 연결하지 못했습니다. 브라우저의 사이트 저장을 허용한 뒤 새로고침해 주세요.';
  }
}

void startScreenPreview();
