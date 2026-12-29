'use strict';

const salesFlows = {
  sample: {
    title: '방문·샘플 영업', icon: 'briefcase-business',
    path: ['문의 접수', '용기 상담', '모델·파트 선정', '샘플 전달', '평가·채택'],
    steps: [
      ['접수 담당자', '문의 접수와 배정', '웹 문의에 회사명과 연락처, 요청 내용을 남깁니다. 에코두레 샘플 신청은 게시글 번호로, 샘플실 방문은 전화 예약으로 접수합니다.', ['intake', 'leads']],
      ['영업사원', '고객사 확인과 용기 상담', '리드에서 ‘용기 상담 시작’을 누릅니다. 용도와 예상 사용량, 고객 요구를 확인하고 다음 행동과 연락일을 정합니다.', ['leads', 'accounts', 'field-sales']],
      ['영업사원', '모델과 파트 선정', '원하는 모델과 몸체·뚜껑 조합을 확인합니다. 모델 추천이나 미등록 품목은 ‘상담 후 모델 확정’에서 지정하고, 전용 규격이 필요하면 맞춤 개발을 요청합니다.', ['field-sales', 'design']],
      ['영업사원', '후보 샘플 전달', '재고와 옵션을 확인하고 ‘샘플 전달 기록’에 품목과 일정을 남깁니다. 택배는 출고와 수령을, 샘플실은 예약과 실제 전달을 구분합니다.', ['field-sales', 'workday']],
      ['고객·영업사원', '파트별 평가와 채택', '고객에게 밀폐 상태와 규격, 사용성을 확인합니다. 몸체와 뚜껑별로 채택·보류·변경 요청을 기록하고 채택한 조합으로 견적을 작성합니다.', ['field-sales', 'order']],
    ],
    exceptions: [
      ['규격이나 밀폐가 맞지 않을 때', '해당 파트에 변경 사유와 다음 확인일을 남기고 대체 샘플을 연결합니다.'],
      ['검토가 보류되거나 끝났을 때', '상담 상태와 사유를 기록합니다. 보류 건은 지정한 날짜에 ‘오늘 할 일’에서 확인합니다.'],
    ],
    example: '배달용 용기의 몸체는 채택됐지만 뚜껑에서 국물이 샙니다. 뚜껑만 교체해 재평가하고 최종 조합을 견적에 넣습니다.',
    sample: ['lead', 'visit'],
  },
  design: {
    title: '맞춤 용기·설계 자료', icon: 'ruler',
    path: ['개발 요청', '시안·도면 등록', '시제품 평가', '고객 확정', '금형·양산 준비'],
    steps: [
      ['영업사원', '맞춤 개발 요청', '방문·샘플 영업에서 상담을 열고 ‘맞춤 개발 요청’을 누릅니다. 개발명과 포장할 음식, 목표 치수·재질을 적고 개발 담당자와 다음 확인일을 지정합니다.', ['field-sales']],
      ['개발 담당자', '시안 등록과 도면 첨부', '‘개발 단계 기록’에서 시안 등록을 선택합니다. 도면 번호와 버전, 변경 사양을 저장한 뒤 해당 판본에 시안과 도면을 첨부합니다.', ['field-sales']],
      ['영업·개발 담당자', '시제품 평가', '실제 전달한 파트를 ‘평가할 시제품’에서 선택하고 고객 의견을 기록합니다. 보완이 필요하면 사유를 남기고 새 시안을 등록합니다.', ['field-sales', 'workday']],
      ['고객·영업사원', '고객 확정과 견적 연결', '고객이 확인한 사양과 근거를 저장하면 해당 시제품이 채택됩니다. 견적에 넣을 파트와 확정 도면의 버전을 확인합니다.', ['field-sales', 'order']],
      ['개발 담당자', '금형 진행과 양산 준비', '확정 사양을 기준으로 금형 진행 상황과 양산 준비 결과를 같은 상담의 개발 이력에 기록합니다.', ['field-sales']],
    ],
    exceptions: [
      ['시제품이 목록에 없을 때', '해당 상담에 실제 전달일을 기록한 뒤 평가할 시제품을 다시 선택합니다.'],
      ['개발을 중단할 때', '중단 사유와 기존 도면을 보관합니다. 개발을 재개할 때는 새 요청으로 시작합니다.'],
    ],
    example: '뚜껑의 결합력을 보완해 두 번째 시안을 등록합니다. 고객이 확정한 도면 번호와 시제품을 연결해 견적에 반영합니다.',
    sample: ['visit', 'quote'],
  },
  order: {
    title: '견적·발주·재주문', icon: 'package-check',
    path: ['견적·승인', '전달·고객 수락', '초도 발주', '납품 확인', '재주문'],
    steps: [
      ['영업사원·승인자', '채택 조합 견적과 승인', '상담에서 ‘채택 조합 견적 작성’을 누릅니다. 박스 수와 입수, 낱개 단가와 세액을 확인하고 승인을 요청합니다.', ['field-sales', 'quotes', 'pipeline']],
      ['영업사원', '견적 전달과 고객 수락', '승인한 견적을 전달하고 ‘외부 전달 기록’에 남깁니다. ‘고객 회신 기록’에서 견적 수락을 선택하고 실제 수락일과 발주서 수령 여부를 기록합니다.', ['quotes', 'workday']],
      ['영업사원', '초도 발주 확정', '발주서를 받으면 ‘초도 발주 등록’에서 품목, 박스 수, 발주 근거와 납품 요청일을 저장합니다. 거래가 수주로 바뀝니다.', ['quotes', 'pack-orders']],
      ['영업·지원 담당자', '납품 확인', '발주 상세의 ‘납품 완료 기록’에 실제 납품일과 수령 근거를 남깁니다. 파손이나 누수 문의는 해당 발주와 품목에 연결합니다.', ['pack-orders', 'tickets']],
      ['영업사원', '재주문과 다음 연락', '같은 조건이면 ‘직전 발주로 재주문’에서 직전 단가와 이번 수량을 확인해 별도 수주로 저장합니다. 다음 연락일을 정합니다.', ['pack-orders', 'field-sales']],
    ],
    exceptions: [
      ['고객이 조건을 바꿀 때', '발주 전에는 변경 견적을 작성해 다시 승인과 고객 수락을 받습니다. 발주 확정 후에는 새 상담에서 견적을 작성합니다.'],
      ['발주서가 늦게 도착할 때', '견적 유효기간 안에 수락한 기록이 있으면 이후에도 발주를 접수할 수 있습니다. 발주서 수령과 초도 발주를 구분해 기록합니다.'],
    ],
    example: '고객이 몸체와 뚜껑 각 10박스의 견적을 수락합니다. 발주서를 받아 초도 발주를 등록하고, 납품 후 같은 조건으로 5박스를 추가 주문받습니다.',
    sample: ['visit', 'quote', 'order', 'ticket'],
  },
  general: {
    title: '일반 거래·계약', icon: 'files',
    path: ['문의 접수', '첫 연락', '거래 전환', '단계 관리', '견적·승인', '수주', '계약·갱신'],
    steps: [
      ['접수 담당자', '문의 접수와 배정', '회사명과 문의자, 유형과 내용을 접수합니다. 자동 배정된 리드와 첫 연락 업무를 확인합니다.', ['intake', 'leads']],
      ['영업사원', '첫 연락과 리드 검토', '구매 목적과 요구사항을 확인하고 연락 결과와 다음 연락일을 남깁니다.', ['leads']],
      ['영업사원', '고객사 연결과 거래 전환', '샘플 평가가 필요 없으면 리드에서 ‘일반 거래로 전환’을 누릅니다. 기존 고객사를 확인하거나 새로 등록하고 예상 금액, 마감일과 다음 조치를 정합니다.', ['leads', 'accounts']],
      ['영업사원·영업관리자', '거래 단계 관리', '발굴·상담·제안·협상 단계별로 고객 의사와 다음 행동을 남기고 예상 금액과 마감일을 갱신합니다.', ['pipeline']],
      ['거래 담당자·승인자', '견적 작성과 승인', '품목과 수량, 단가, 유효일을 입력해 승인을 요청합니다. 승인자는 조건을 검토하고 반려할 때 사유를 남깁니다.', ['quotes']],
      ['거래 담당자', '고객 수락과 수주', '고객에게 전달한 견적에서 수락을 기록합니다. 수주 기준에 따라 ‘수주 등록’ 또는 ‘계약 체결 및 수주’를 진행합니다.', ['quotes', 'pipeline']],
      ['계약 담당자', '계약 등록과 갱신', '수주 거래에 계약 기간과 갱신 검토일을 등록합니다. 승인 견적을 연결하면 견적 총액이 계약 금액에 반영됩니다.', ['contracts']],
    ],
    exceptions: [
      ['이미 용기 상담이 연결된 리드', '연결된 상담을 열어 샘플 평가와 채택 조합 견적을 진행합니다.'],
      ['거래가 무산됐을 때', '파이프라인에서 실주 사유를 종료 메모에 기록합니다.'],
    ],
    example: '정기 공급 문의를 일반 거래로 전환합니다. 견적 수락 후 계약을 체결하고 갱신 검토일에 맞춰 후속 업무를 등록합니다.',
    sample: ['lead', 'deal', 'quote', 'contract'],
  },
};

const businessFlows = {
  'workspace-flow': {
    title: '워크스페이스 업무 흐름', summary: '당일 우선순위를 정하고 주간 영업회의의 결정 사항을 후속 업무로 관리합니다.',
    steps: [
      ['영업사원·영업관리자', '현황 점검', '담당자와 집계 월을 선택해 진행 거래, 수주액, 신규 리드와 첫 응대 대기를 확인합니다.', ['overview']],
      ['각 업무 담당자', '당일 업무 처리', '기한이 지난 업무와 오늘 마감 업무부터 열어 처리 결과를 원본에 남깁니다.', ['workday']],
      ['업무 담당자·영업관리자', '실행 과제 배정', '원본 기록에 후속 업무를 연결하고 담당자와 기한을 지정합니다. 처리한 업무는 완료로 변경합니다.', ['followups']],
      ['영업관리자·영업팀', '주간 실적 검토', '이번 주와 지난주의 리드·수주·실주를 비교합니다. 회의록을 저장하고 결정 사항별 담당자와 기한을 정합니다.', ['weekly']],
      ['관리자', '회의 확정과 공유', '확정 당시 후속 업무는 회의 화면과 엑셀에서 확인합니다. 확정 후에도 현재 후속 업무에서 기한을 바꾸거나 완료할 수 있습니다.', ['weekly', 'followups']],
    ],
    exceptions: [
      ['업무 기한 경과', '원본에 지연 사유와 다음 행동을 기록하고 새 기한을 정합니다. 미전환 웹 문의의 첫 연락 기한을 바꾸면 리드의 다음 연락일에도 반영됩니다.'],
      ['회의 업무 미완료', '이전 주의 미완료 업무는 자동으로 이월됩니다. 기존 업무에서 기한을 바꾸면 이력이 이어집니다. 완료·취소 이력은 업무를 등록한 주에서 확인합니다.'],
      ['회의 업무 중복', '업무명·담당자·기한이 같으면 기존 업무를 확인하세요. 실제로 다른 일이라면 별도 업무로 등록하세요. 이미 중복된 건은 중복 의심에서 비교한 뒤 불필요한 업무만 취소할 수 있습니다.'],
    ],
    example: '수주 기록을 주간회의에서 확인하고 미회신 샘플과 예정된 재주문 연락에 담당자와 기한을 지정합니다.',
    sample: ['visit', 'meeting'],
  },
  'sales-flow': { title: '영업 업무 흐름' },
  'operations-flow': {
    title: '서비스·운영 업무 흐름', summary: '고객의 첫 응대부터 해결, 운영 지표와 계정·데이터 점검까지 연결합니다.',
    steps: [
      ['접수 담당자·영업관리자', '납품·품질 문의 접수와 배정', '고객사, 문의 내용, 우선순위, 담당자와 첫 응대 기한을 입력합니다. 발주에서 접수하면 고객사와 발주가 연결되고 파손, 누수, 수량 부족 등의 문의 품목을 지정할 수 있습니다.', ['tickets']],
      ['티켓 담당자', '첫 응대와 해결', '첫 응대 시각을 기록하고 처리 상태를 관리합니다. 해결 내용을 남긴 뒤 해결로 저장합니다.', ['tickets', 'alerts']],
      ['각 기록 담당자', '고객 이력 기록', '고객사와 거래, 티켓에 전화·이메일·미팅 결과를 남겨 다음 담당자가 확인할 수 있게 합니다.', ['activities']],
      ['영업관리자·관리자', '운영 지표 점검', '리드 전환율, 수주율과 수주액, 첫 응대 기한 준수율을 월·담당자별로 확인합니다. 개선 과제를 회의와 후속 업무로 넘깁니다.', ['reports']],
      ['관리자', '데이터 이관과 백업', 'CSV 미리보기에서 오류와 중복을 확인하고 가져옵니다. 관리자 작업 기록을 확인하고 복구용 백업을 보관합니다.', ['admin']],
      ['관리자', '계정과 권한 관리', '사용자를 등록하거나 역할을 변경합니다. 담당 기록을 확인하고 필요한 경우 재배정한 뒤 계정을 중지합니다.', ['staff']],
    ],
    exceptions: [
      ['첫 응대 기한 임박 또는 경과', '아직 응대하지 않은 티켓은 기한 60분 이내 또는 기한 경과 알림을 확인합니다. 담당자가 처리하기 어려우면 영업관리자에게 재배정을 요청합니다.'],
      ['이관 오류 또는 담당자 변경', 'CSV 중복은 건너뛰고 오류를 고친 뒤 적용합니다. 사용자 중지 전에는 미완료 티켓과 후속 업무를 확인합니다.'],
    ],
    example: '같은 고객사의 발주 품목과 지원 티켓을 열어 첫 응대 기한을 점검합니다.',
    sample: ['account', 'order', 'ticket'],
  },
  'reference-flow': {
    title: '기준정보 업무 흐름', summary: '고객사 연락처, 견적, 웹 문의에 공통으로 쓰는 값을 미리 등록하고 변경 이력을 확인합니다.',
    steps: [
      ['관리자', '품목 분류와 판매 단위 등록', '품목을 등록하기 전에 견적과 품목 검색에 사용할 분류와 단위를 정합니다.', ['catalog-categories', 'catalog-units']],
      ['관리자', '품목과 기본 판매 단가 관리', '품목별 단가와 사용 상태를 관리하고 변경한 값은 이력에서 확인합니다.', ['catalog-items', 'catalog-prices', 'catalog-history']],
      ['관리자','용기 규격과 샘플 제공 설정','품목 마스터에서 제품 모델을 선택하고 파트, 호환 그룹, 재질·치수·색상, 박스 입수와 샘플 제공 가능 여부를 등록합니다.',['field-sales','catalog-items']],
      ['관리자', '연락처 선택값 준비', '대표 연락처와 추가 연락처에 사용할 직책을 등록하고, 추가 연락처의 담당 업무를 정의합니다.', ['contact-positions', 'contact-duties']],
      ['관리자', '빠른 입력 항목 설정', '상담 단계별 공용 문구, 추천 행동과 연락일을 정하고 상담 이력과 후속 업무를 연결합니다.', ['quick-templates', 'field-sales', 'followups']],
      ['관리자', '견적 이메일 문구 등록', '공용 제목과 본문을 등록하고, 발송 화면에 자동으로 채울 기본 템플릿을 하나 지정할 수 있습니다.', ['quote-email-templates', 'quotes']],
      ['관리자', '웹 문의 배정 기준 설정', '문의 유형별 담당자와 유형이 일치하지 않을 때 사용할 기본 담당자를 지정합니다.', ['inquiry-routing', 'intake']],
    ],
    exceptions: [
      ['기준정보 사용 중지', '분류·단위·직책·담당 업무를 사용 중지하면 신규 등록의 선택 목록에서 빠집니다. 이미 등록된 기록에서는 연결한 값을 확인할 수 있습니다.'],
      ['단가 변경', '새로 견적에 추가하는 품목에는 변경된 기본 판매 단가가 채워집니다. 이미 저장된 견적의 품목에는 저장 당시 단가가 표시됩니다.'],
    ],
    example: '고객사 연락처에 직책과 담당 업무를 연결하고, 견적에서 등록된 품목을 골라 사용합니다.',
    sample: ['account', 'quote'],
  },
};

function flowDestination(route) {
  if (Object.hasOwn(salesFlows, route)) {
    return `<a class="button flow-link flow-next" href="#sales-flow?flow=${route}">${escapeHtml(salesFlows[route].title)}<span aria-hidden="true">→</span></a>`;
  }
  const label = escapeHtml(routes[route]);
  return canOpenWorkspaceMenu(route, data.user)
    ? `<a class="button flow-link" href="#${route}">${label}<span aria-hidden="true">→</span></a>`
    : `<span class="flow-restricted">${label} · 관리자 전용</span>`;
}

function currentFieldCase(progress) {
  const selected = progress?.selected;
  if (selected) {
    const {lead,deal}=selected;
    const contract = deal && data.contracts.filter(c => c.dealId === deal.id).sort(byNewest('createdAt'))[0];
    const quote = deal && data.quotes.find(q => q.dealId === deal.id && (contract?.quoteId ? q.id === contract.quoteId : currentQuote(q)));
    return {name:deal?customer(deal.accountId):lead.company,
      lead:lead && [recordLink('lead',lead.id,'접수 리드 보기'),lead.name],
      contract:contract && [recordLink('contract',contract.id,'계약 보기'),contract.reference],
      deal:deal && [recordLink('deal',deal.id,'연결 거래 보기'),deal.name],
      quote:quote && [recordLink('quote',quote.id,'견적 보기'),quote.title]};
  }
  const visit = progress ? progress.visit : data.fieldVisits[0];
  if (!visit) return {};
  const name = customer(visit.accountId);
  const order = packPurchases(visit).at(-1);
  const ticket = order && data.tickets.find(t=>t.fieldOrderId===order.id);
  const link=(kind,id,label,detail)=>id && [recordLink(kind,id,label),detail];
  return {name,account:link('account',visit.accountId,'고객사 보기',name),visit:link('pack-visit',visit.id,'상담 이력 보기',visit.purpose),
    lead:link('lead',visit.leadId,'접수 리드 보기',visit.contact),quote:link('quote',visit.quoteId,'채택 견적 보기',visit.purpose),
    order:order && link('pack-visit',visit.id,'발주 이력 보기',order.reference),
    meeting:order && link('meeting-week',calendarMonday(order.orderedOn),'발주 주간회의 보기',order.orderedOn),
    ticket:ticket && link('ticket',ticket.id,'납품·품질 문의 보기',ticket.title)};
}

function salesFlowNav(active) {
  return `<nav class="sales-flow-nav" aria-label="영업 업무 유형">${Object.entries(salesFlows).map(([key, flow]) =>
    `<a href="#sales-flow?flow=${key}"${key === active ? ' aria-current="page"' : ''}>${uiIcon(flow.icon)}${escapeHtml(flow.title)}</a>`
  ).join('')}</nav>`;
}

function businessFlowPage() {
  const route = currentRoute();
  const page = businessFlows[route];
  if (!canOpenWorkspaceMenu(route, data.user)) return heading(page.title, '관리자 권한이 필요합니다.');
  const progress = route === 'sales-flow' ? salesProgress() : null;
  const flow = progress ? salesFlows[progress.flow] : page;
  const steps = flow.steps.map(([actor, title, detail, destinations], index) => `<li class="flow-step"${progress?.activeIndex === index ? ' aria-current="step"' : ''}>
    <div class="flow-step-meta"><span class="flow-number" aria-hidden="true">${index + 1}</span><span>${escapeHtml(actor)}</span></div>
    <h3>${escapeHtml(title)}</h3><p>${escapeHtml(detail)}</p>
    ${salesStepProgress(progress?.rows[index])}
    <div class="flow-step-links">${destinations.map(flowDestination).join('')}</div>
  </li>`).join('');
  const exceptions = flow.exceptions.map(([title, detail]) => `<div><dt>${escapeHtml(title)}</dt><dd>${escapeHtml(detail)}</dd></div>`).join('');
  const sample = currentFieldCase(progress);
  const links = flow.sample.map(key => sample[key]).filter(Boolean);
  const caseRecords = links.length ? `<h3 class="subhead">${escapeHtml(sample.name)}</h3><ul class="flow-case-list">${links.map(([link, detail]) =>
    `<li>${link}<span class="row-sub">${escapeHtml(detail)}</span></li>`).join('')}</ul>` : '';
  const content = `<section aria-labelledby="flow-steps-heading" class="flow-sequence">
      <h2 class="subhead" id="flow-steps-heading">${progress ? escapeHtml(flow.title) + ' <span>' + flow.steps.length + '단계</span>' : '담당자별 단계'}</h2>
      <ol class="flow-step-list" role="list">${steps}</ol>
    </section>
    <div class="flow-reference">
      <section class="panel flow-support" aria-labelledby="flow-exceptions-heading">
        <h2 id="flow-exceptions-heading">예외 처리</h2><dl class="flow-exceptions">${exceptions}</dl>
      </section>
      <section class="panel flow-support" aria-labelledby="flow-case-heading">
        <h2 id="flow-case-heading">연계 사례</h2><p>${escapeHtml(flow.example)}</p>${caseRecords}
      </section>
    </div>`;
  const summary = progress ? flow.path.map(label => `<span class="sales-path-step">${escapeHtml(label)}</span>`).join(' ') : escapeHtml(flow.summary);
  const intro = heading(escapeHtml(page.title), summary);
  if (!progress) return `<div class="flow-intro">${intro}</div>${content}`;
  return `<div class="sales-flow">${intro}${salesFlowNav(progress.flow)}${progress.markup}
    <div class="sales-flow-content">${content}</div></div>`;
}
