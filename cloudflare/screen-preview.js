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
