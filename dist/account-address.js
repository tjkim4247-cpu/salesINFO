'use strict';

const mapsEmbedKey = document.querySelector('meta[name="google-maps-embed-key"]').content;
let postcodeSdk;

let deliveryAddressSequence = 0;
const mapTimers = new WeakMap();

function accountMapPreview(address) {
  if (!address) return '';
  const query = `대한민국 ${address}`;
  const fullMap = new URL('https://www.google.com/maps/search/');
  fullMap.search = new URLSearchParams({ api: '1', query });
  const preview = new URL(mapsEmbedKey ? 'https://www.google.com/maps/embed/v1/place' : 'https://www.google.com/maps');
  preview.search = new URLSearchParams(mapsEmbedKey
    ? { key: mapsEmbedKey, q: query, language: 'ko', region: 'KR' }
    : { q: query, output: 'embed', hl: 'ko', z: '16' });
  return `<div class="address-map-preview">
    <iframe title="${escapeHtml(address)} 위치 미리보기" src="${escapeHtml(preview.href)}" loading="lazy"
      referrerpolicy="strict-origin-when-cross-origin" tabindex="-1" aria-hidden="true"></iframe>
    <a href="${escapeHtml(fullMap.href)}" target="_blank" rel="noopener noreferrer"
      aria-label="${escapeHtml(address)} Google 지도에서 보기 (새 창)">Google 지도에서 보기 ↗</a>
  </div>`;
}

function addressBlock(item, editable, delivery = false) {
  const base = item.baseAddress || '';
  const name = item.name || '';
  const panelId = delivery ? `delivery-postcode-${++deliveryAddressSequence}` : 'account-postcode-search';
  const addressInput = (key, attrs) => {
    const inputName = delivery ? `deliverySite${key[0].toUpperCase()}${key.slice(1)}` : key;
    return input(inputName, item[key], `data-address-field="${key}" ${attrs}`);
  };
  const title = delivery ? '납품처' : '고객사 주소';
  const search = `<button type="button" class="button" data-action="address-search" aria-expanded="false" aria-controls="${panelId}">주소 검색</button>`;
  const controls = editable ? `<div class="account-contacts-head">
      ${delivery ? field('납품처명', addressInput('name', 'required maxlength="65" placeholder="예: 인천 물류센터"')) : '<h3 class="subhead">고객사 주소</h3>'}
      <div class="address-tools">${search}${delivery ? action('remove-delivery-site','제거','text') : ''}</div></div>
    <div id="${panelId}" data-postcode-search hidden></div>
    <div class="form-grid address-fields">
      ${field('우편번호', addressInput('postalCode', `class="address-postcode" inputmode="numeric" autocomplete="${delivery ? 'off' : 'postal-code'}" maxlength="5" pattern="[0-9]{5}" placeholder="5자리"`))}
      ${field('기본주소', addressInput('baseAddress', `maxlength="200" placeholder="도로명·건물번호 또는 지번" ${delivery ? 'required' : ''}`))}
      ${field('상세주소', addressInput('addressDetail', 'maxlength="120" placeholder="동·층·호수"'), true)}
    </div>` : `<h${delivery ? 4 : 3} class="subhead">${escapeHtml(delivery ? name : title)}</h${delivery ? 4 : 3}>${base
      ? facts([['우편번호', item.postalCode], ['기본주소', base], ['상세주소', item.addressDetail]])
      : '<p class="panel-caption">등록된 주소가 없습니다.</p>'}`;
  return `<section class="account-address ${delivery ? 'delivery-site' : 'section-stack full'}" ${delivery ? 'data-delivery-site' : ''} aria-label="${escapeHtml(delivery && name ? name : title)}">
    ${controls}<div data-address-map data-base="${escapeHtml(base)}">${accountMapPreview(base)}</div></section>`;
}

function accountAddressSection(item, editable) {
  const sites = item.deliverySites || [];
  return `${addressBlock(item, editable)}
    <section class="section-stack full delivery-sites" aria-label="납품처">
      <div class="account-contacts-head"><h3 class="subhead">납품처</h3>
        ${editable ? action('add-delivery-site', '+ 납품처 추가') : ''}</div>
      <div data-delivery-sites>${sites.map(site => addressBlock(site, editable, true)).join('')}</div>
      <p class="panel-caption delivery-sites-empty">등록된 납품처가 없습니다.</p>
    </section>`;
}

function updateAddressMap(section, value) {
  clearTimeout(mapTimers.get(section));
  const map = section.querySelector('[data-address-map]');
  const address = value.trim();
  map.removeAttribute('data-map-pending');
  if (map.dataset.base === address) return;
  map.dataset.base = address;
  map.innerHTML = accountMapPreview(address);
}

function queueAddressMap(input) {
  const section = input.closest('.account-address');
  clearTimeout(mapTimers.get(section));
  const address = input.value.trim();
  const map = section.querySelector('[data-address-map]');
  if (!address || map.dataset.base === address) return updateAddressMap(section, address);
  map.setAttribute('data-map-pending', '');
  mapTimers.set(section, setTimeout(() => {
    if (section.isConnected) updateAddressMap(section, input.value);
  }, 450));
}

function editedDeliverySites(list) {
  return Array.from(list.querySelectorAll('[data-delivery-site]'), row =>
    Object.fromEntries(Array.from(row.querySelectorAll('[data-address-field]'), el => [el.dataset.addressField, el.value.trim()])));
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
  const section = button.closest('.account-address');
  const panel = section.querySelector('[data-postcode-search]');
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
        const fields = Object.fromEntries(Array.from(section.querySelectorAll('[data-address-field]'), el=>[el.dataset.addressField,el]));
        if (base !== fields.baseAddress.value.trim() || result.zonecode !== fields.postalCode.value.trim()) fields.addressDetail.value = '';
        fields.postalCode.value = result.zonecode;
        fields.baseAddress.value = base;
        updateAddressMap(section, base);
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
