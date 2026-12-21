'use strict';

const businessFlows = {
  'workspace-flow': {
    title: '워크스페이스 업무 흐름', summary: '당일 우선순위를 정하고 주간 영업회의의 결정 사항을 후속 업무로 관리합니다.',
    steps: [
      ['영업사원·영업관리자', '현황 점검', '담당자와 집계 월을 선택해 진행 거래, 수주액, 신규 리드와 첫 응대 대기를 확인합니다.', ['overview']],
      ['각 업무 담당자', '당일 업무 처리', '기한이 지난 업무와 오늘 마감 업무부터 열어 처리 결과를 원본에 남깁니다.', ['workday']],
      ['업무 담당자·영업관리자', '실행 과제 배정', '원본 기록에 후속 업무를 연결하고 담당자와 기한을 지정합니다. 처리한 업무는 완료로 변경합니다.', ['followups']],
      ['영업관리자·영업팀', '주간 실적 검토', '이번 주와 지난주의 리드·수주·실주를 비교합니다. 회의록을 저장하고 결정 사항별 담당자와 기한을 정합니다.', ['weekly']],
      ['관리자', '회의 확정과 공유', '실적과 회의록을 확정하고 필요한 경우 엑셀을 내려받습니다. 확정 이후 실행 과제는 후속 업무에서 관리합니다.', ['weekly', 'followups']],
    ],
    exceptions: [
      ['업무 기한 경과', '원본에 지연 사유와 다음 행동을 기록하고 새 기한을 정합니다. 미전환 웹 문의의 첫 연락 기한을 바꾸면 리드의 다음 연락일에도 반영됩니다.'],
      ['회의 업무 미완료', '당시 실적은 확정본에서 조회하고, 미완료 후속 업무는 다음 회의에서 확인합니다. 기존 확정본에서 누락된 보관 항목은 엑셀 회의록 시트에 표시됩니다.'],
    ],
    example: '수주 기록을 주간회의에서 확인하고 착수 일정에 담당자와 기한을 지정합니다.',
    sample: ['meeting', 'followup'],
  },
  'sales-flow': {
    title: '영업 업무 흐름', summary: '신규 문의를 배정하고 영업 기회, 승인 견적과 계약·갱신으로 연결합니다.',
    steps: [
      ['접수 담당자·연동 시스템', '문의 접수와 배정', '회사, 문의자, 유형과 내용을 접수합니다. 자동 배정으로 리드와 첫 연락 업무가 생깁니다.', ['intake']],
      ['영업사원', '첫 연락과 리드 검토', '고객 요구를 확인하고 연락 결과와 다음 연락일을 남깁니다. 구매 목적이 확인되면 거래로 전환합니다.', ['leads']],
      ['영업사원', '고객사 연결과 영업 기회 전환', '리드를 전환하면 같은 이름의 고객사를 찾아 연결하거나 새 고객사를 등록합니다. 예상 금액, 마감일과 다음 행동을 정합니다.', ['leads', 'accounts']],
      ['영업사원·영업관리자', '거래 단계 관리', '발굴·상담·제안·협상 단계에서 예상 금액과 마감일을 갱신하고 고객 의사와 다음 행동을 기록합니다.', ['pipeline']],
      ['거래 담당자 → 영업관리자·관리자', '견적 작성과 승인', '품목·금액·유효일을 입력해 승인을 요청합니다. 검토자는 승인하거나 사유를 남겨 반려합니다.', ['quotes']],
      ['거래 담당자', '고객 수락 확인과 수주', '고객 수락을 확인한 후 승인 견적에서 수주를 기록합니다. 거래 종료일이 영업 실적에 반영됩니다.', ['quotes', 'pipeline']],
      ['거래·계약 담당자', '계약 등록과 갱신', '수주 거래에 계약 기간과 갱신 검토일을 등록합니다. 승인 견적을 연결하면 견적 총액을 계약 금액으로 적용합니다.', ['contracts']],
    ],
    exceptions: [
      ['견적 반려 또는 유효일 경과', '반려 사유를 확인해 견적 조건을 수정한 뒤 다시 요청합니다. 승인 대기 중에는 내용이 잠기므로 유효일이 지난 대기 견적은 반려 후 수정합니다.'],
      ['담당자 부재 또는 실주', '영업관리자나 관리자가 담당자를 재배정합니다. 거래를 놓쳤다면 거래에 실주 사유를 남기고 종료합니다.'],
      ['갱신 검토일 미입력', '종료일이 있는 계약은 종료 30일 전과 시작일 중 늦은 날짜를 갱신 검토일로 사용합니다.'],
    ],
    example: '웹 문의 리드에서 거래를 만들고 승인 견적을 연결해 수주와 계약을 기록합니다.',
    sample: ['lead', 'deal', 'quote', 'contract'],
  },
  'operations-flow': {
    title: '서비스·운영 업무 흐름', summary: '고객의 첫 응대부터 해결, 운영 지표와 계정·데이터 점검까지 연결합니다.',
    steps: [
      ['접수 담당자·영업관리자', '지원 티켓 접수와 배정', '고객사, 문의 내용, 우선순위, 담당자와 첫 응대 기한을 입력합니다. 계약 문의라면 같은 고객사의 계약을 연결합니다.', ['tickets']],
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
    example: '같은 고객사의 계약과 지원 티켓을 확인해 첫 응대 기한을 점검합니다.',
    sample: ['account', 'contract', 'ticket'],
  },
  'reference-flow': {
    title: '기준정보 업무 흐름', summary: '고객사 연락처, 견적, 웹 문의에 공통으로 쓰는 값을 미리 등록하고 변경 이력을 확인합니다.',
    steps: [
      ['관리자', '품목 분류와 판매 단위 등록', '품목을 등록하기 전에 견적과 품목 검색에 사용할 분류와 단위를 정합니다.', ['catalog-categories', 'catalog-units']],
      ['관리자', '품목과 기본 판매 단가 관리', '품목별 단가와 사용 상태를 관리하고 변경한 값은 이력에서 확인합니다.', ['catalog-items', 'catalog-prices', 'catalog-history']],
      ['관리자', '연락처 선택값 준비', '대표 연락처와 추가 연락처에 사용할 직책을 등록하고, 추가 연락처의 담당 업무를 정의합니다.', ['contact-positions', 'contact-duties']],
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
  'design-flow': {
    title: '설계 자료 업무 흐름', summary: '업무에서 발견한 문제를 기능 비교, 개선 범위 합의와 샘플 검증으로 연결합니다.',
    steps: [
      ['운영 책임자·업무 담당자', '업무 문제 확인', '회의록이나 운영 리포트에서 문제를 찾고 어떤 담당자가 어느 단계에서 어려움을 겪는지 정리합니다.', ['weekly', 'reports']],
      ['운영 책임자·기획 담당자', '기능과 범위 비교', 'Salesforce 기능 분석에서 현재 지원하는 범위와 추가 검토가 필요한 부분을 비교합니다.', ['analysis']],
      ['기획·개발 담당자와 업무 검토자', '개선 기준 합의와 검증', '입력, 권한, 예외와 완료 조건을 정하고 로컬 샘플에서 검증합니다. 후속 조치는 회의록이나 후속 업무에 남깁니다.', ['weekly', 'followups']],
    ],
    exceptions: [
      ['적용 범위가 불명확할 때', '현재 시안에서 확인 가능한 기능과 추가 구현 과제를 구분하고, 완료 기준을 합의한 뒤 검증합니다.'],
      ['확정 후 기록을 비교할 때', '담당자나 상태가 바뀌면 현재 거래와 확정 회의의 집계 기록을 각각 열어 확인합니다.'],
    ],
    example: '현재 거래와 확정 회의의 건별 기록을 열어 담당자와 상태가 보관 시점 기준으로 조회되는지 비교합니다.',
    sample: ['deal', 'meeting'],
  },
};

function flowDestination(route) {
  const label = escapeHtml(routes[route]);
  return canOpenWorkspaceMenu(route, data.user)
    ? `<a class="button flow-link" href="#${route}">${label}<span aria-hidden="true">→</span></a>`
    : `<span class="flow-restricted">${label} · 관리자 전용</span>`;
}

function liftworksFlowSample() {
  const client = data.accounts.find(item => item.name === '[샘플] 리프트웍스');
  if (!client) return {};
  const contract = data.contracts.find(item => item.accountId === client.id && item.reference === 'DEMO-2026-PILOT-01');
  const deal = contract && getRecord('deal', contract.dealId);
  const quote = contract && data.quotes.find(item => item.id === contract.quoteId);
  const lead = deal && data.leads.find(item => item.dealId === deal.id);
  const tickets = data.tickets.filter(item => item.accountId === client.id);
  const ticket = tickets.find(responseDue) || tickets[0];
  const followup = data.followups.find(item => item.targetKind === 'meeting' && item.title === '[샘플] 리프트웍스 파일럿 착수 일정·검수 범위 확인');
  const week = followup?.targetId || (deal?.closedAt ? calendarMonday(deal.closedAt.slice(0, 10)) : '');
  return {
    account: [recordLink('account', client.id, '리프트웍스 고객사 열기'), '고객사 연락처와 연결 기록'],
    contract: contract && [recordLink('contract', contract.id, '등록 계약 열기'), `${contract.reference} · ${krw(contract.amount)}`],
    deal: deal && [recordLink('deal', deal.id, '영업 기회 열기'), `${ownerName(deal.owner)} · ${deal.stage}`],
    quote: quote && [recordLink('quote', quote.id, '견적 열기'), `${quote.status} · ${krw(quote.total)}`],
    lead: lead && [recordLink('lead', lead.id, '접수 리드 열기'), `${ownerName(lead.owner)} · ${lead.status}`],
    ticket: ticket && [recordLink('ticket', ticket.id, '같은 고객사의 지원 티켓 열기'), `${ticket.status} · 응대 기한 ${shortDate(ticket.due)}`],
    followup: followup && [recordLink('followup', followup.id, '착수 일정 후속 업무 열기'), `${ownerName(followup.owner)} · ${shortDate(followup.due)} 기한`],
    meeting: week && [recordLink('meeting-week', week, '리프트웍스 주간회의 열기'), `${fullDate(week)} 주간회의`],
  };
}

function businessFlowPage() {
  const route = currentRoute();
  const flow = businessFlows[route];
  if (!canOpenWorkspaceMenu(route, data.user)) return heading(flow.title, '관리자 권한이 필요합니다.');
  const progress = route === 'sales-flow' ? salesProgress() : null;
  const steps = flow.steps.map(([actor, title, detail, destinations], index) => `<li class="flow-step"${progress?.activeIndex === index ? ' aria-current="step"' : ''}>
    <div class="flow-step-meta"><span class="flow-number" aria-hidden="true">${index + 1}</span><span>${escapeHtml(actor)}</span></div>
    <h3>${escapeHtml(title)}</h3><p>${escapeHtml(detail)}</p>
    ${salesStepProgress(progress?.rows[index])}
    <div class="flow-step-links">${destinations.map(flowDestination).join('')}</div>
  </li>`).join('');
  const exceptions = flow.exceptions.map(([title, detail]) => `<div><dt>${escapeHtml(title)}</dt><dd>${escapeHtml(detail)}</dd></div>`).join('');
  const sample = liftworksFlowSample();
  const links = flow.sample.map(key => sample[key]).filter(Boolean);
  const caseRecords = links.length ? `<h3 class="subhead">[샘플] 리프트웍스</h3><ul class="flow-case-list">${links.map(([link, detail]) =>
    `<li>${link}<span class="row-sub">${escapeHtml(detail)}</span></li>`).join('')}</ul>` : '';
  return `<div class="flow-intro">${heading(escapeHtml(flow.title), escapeHtml(flow.summary))}</div>
    ${progress?.markup || ''}
    <section aria-labelledby="flow-steps-heading" class="flow-sequence">
      <h2 class="subhead" id="flow-steps-heading">담당자별 단계</h2><ol class="flow-step-list" role="list">${steps}</ol>
    </section>
    <div class="flow-reference">
      <section class="panel flow-support" aria-labelledby="flow-exceptions-heading">
        <h2 id="flow-exceptions-heading">예외 처리</h2><dl class="flow-exceptions">${exceptions}</dl>
      </section>
      <section class="panel flow-support" aria-labelledby="flow-case-heading">
        <h2 id="flow-case-heading">연계 사례</h2><p>${escapeHtml(flow.example)}</p>${caseRecords}
      </section>
    </div>`;
}
