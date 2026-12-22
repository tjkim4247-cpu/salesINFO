'use strict';

const mapsEmbedKey = document.querySelector('meta[name="google-maps-embed-key"]').content;
let postcodeSdk;

function accountMapActions(baseAddress) {
  if (!baseAddress) return '';
  const url = new URL('https://www.google.com/maps/search/');
  url.search = new URLSearchParams({ api: '1', query: `대한민국 ${baseAddress}` });
  return `<div class="address-map-actions">
    ${mapsEmbedKey ? '<button type="button" class="button" data-action="address-map" aria-expanded="false">지도 펼치기</button>' : ''}
    <a class="button" href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer" aria-label="Google 지도에서 보기 (새 창)">Google 지도에서 보기 ↗</a>
  </div>`;
}

function accountAddressSection(item, editable) {
  const base = item.baseAddress || '';
  const controls = editable ? `
    <div class="account-contacts-head"><h3 class="subhead">고객사 주소</h3>
      <button type="button" class="button" data-action="address-search" aria-expanded="false" aria-controls="account-postcode-search">주소 검색</button></div>
    <div id="account-postcode-search" hidden></div>
    <div class="form-grid address-fields">
      ${field('우편번호', input('postalCode', item.postalCode, 'class="address-postcode" inputmode="numeric" autocomplete="postal-code" maxlength="5" pattern="[0-9]{5}" placeholder="5자리"'))}
      ${field('기본주소', input('baseAddress', base, 'maxlength="200" placeholder="도로명·건물번호 또는 지번"'))}
      ${field('상세주소', input('addressDetail', item.addressDetail, 'maxlength="120" placeholder="동·층·호수"'), true)}
    </div>` : `<h3 class="subhead">고객사 주소</h3>${base
      ? facts([['우편번호', item.postalCode], ['기본주소', base], ['상세주소', item.addressDetail]])
      : '<p class="panel-caption">등록된 주소가 없습니다.</p>'}`;
  return `<section class="account-address section-stack full" aria-label="고객사 주소">${controls}
    <div data-address-map data-base="${escapeHtml(base)}">${accountMapActions(base)}</div></section>`;
}

function updateAddressMap(section, value) {
  const map = section.querySelector('[data-address-map]');
  const base = value.trim();
  if (map.dataset.base === base) return;
  map.dataset.base = base;
  map.innerHTML = accountMapActions(base);
}

function showAddressMap(button) {
  const map = button.closest('[data-address-map]');
  const existing = map.querySelector('iframe');
  if (existing) existing.remove();
  else {
    const url = new URL('https://www.google.com/maps/embed/v1/place');
    url.search = new URLSearchParams({ key: mapsEmbedKey, q: `대한민국 ${map.dataset.base}`, language: 'ko', region: 'KR' });
    const frame = document.createElement('iframe');
    frame.title = `고객사 위치 · ${map.dataset.base}`;
    frame.className = 'address-map-frame';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.allowFullscreen = true;
    frame.src = url.href;
    map.append(frame);
  }
  button.setAttribute('aria-expanded', String(!existing));
  button.textContent = existing ? '지도 펼치기' : '지도 접기';
}

function loadPostcodeSdk() {
  if (window.kakao?.Postcode) return Promise.resolve(window.kakao.Postcode);
  postcodeSdk ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const failed = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('Postcode SDK unavailable'));
    };
    const timeout = setTimeout(failed, 12000);
    script.onload = () => {
      clearTimeout(timeout);
      if (window.kakao?.Postcode) resolve(window.kakao.Postcode);
      else failed();
    };
    script.onerror = failed;
    script.src = 'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
    document.head.append(script);
  }).catch(error => {
    postcodeSdk = undefined;
    throw error;
  });
  return postcodeSdk;
}

async function toggleAddressSearch(button) {
  const form = button.form;
  const panel = form.querySelector('#account-postcode-search');
  const closeSearch = () => {
    panel.replaceChildren();
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    button.textContent = '주소 검색';
  };
  if (button.getAttribute('aria-expanded') === 'true') {
    closeSearch();
    return;
  }
  panel.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  button.textContent = '검색 닫기';
  panel.innerHTML = '<p class="panel-caption" role="status">주소 검색을 불러오는 중입니다.</p><div class="address-search-frame" hidden></div>';
  const status = panel.firstElementChild;
  const host = panel.lastElementChild;
  try {
    const Postcode = await loadPostcodeSdk();
    if (!host.isConnected || !dialog.open) return;
    status.textContent = '도로명, 지번 또는 건물명으로 검색하세요. 검색창이 열리지 않으면 주소를 직접 입력할 수 있습니다.';
    host.hidden = false;
    new Postcode({ width: '100%', height: '100%', minWidth: 0, submitMode: false, shorthand: false,
      oncomplete(result) {
        if (!host.isConnected || !dialog.open) return;
        const base = (result.userSelectedType === 'J' ? result.jibunAddress : result.roadAddress) || result.address;
        if (!base || !/^\d{5}$/.test(result.zonecode)) {
          status.textContent = '우편번호와 기본주소가 있는 검색 결과를 선택해 주세요.';
          return;
        }
        const fields = form.elements;
        if (base !== fields.baseAddress.value.trim() || result.zonecode !== fields.postalCode.value.trim()) fields.addressDetail.value = '';
        fields.postalCode.value = result.zonecode;
        fields.baseAddress.value = base;
        updateAddressMap(button.closest('.account-address'), base);
        closeSearch();
        fields.addressDetail.focus();
      },
    }).embed(host, { autoClose: false });
  } catch {
    if (!host.isConnected) return;
    closeSearch();
    panel.hidden = false;
    panel.append(status);
    status.textContent = '주소 검색을 불러오지 못했습니다. 다시 검색하거나 우편번호와 기본주소를 직접 입력해 주세요.';
  }
}
