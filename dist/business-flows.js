'use strict';

const legacySalesSteps = [
      ['접수 담당자·연동 시스템', '문의 접수와 배정', '회사, 문의자, 유형과 내용을 접수합니다. 자동 배정으로 리드와 첫 연락 업무가 생깁니다.', ['intake']],
      ['영업사원', '첫 연락과 리드 검토', '고객 요구를 확인하고 연락 결과와 다음 연락일을 남깁니다. 구매 목적이 확인되면 거래로 전환합니다.', ['leads']],
      ['영업사원', '고객사 연결과 영업 기회 전환', '리드를 전환하면 같은 이름의 고객사를 찾아 연결하거나 새 고객사를 등록합니다. 예상 금액, 마감일과 다음 행동을 정합니다.', ['leads', 'accounts']],
      ['영업사원·영업관리자', '거래 단계 관리', '발굴·상담·제안·협상 단계에서 예상 금액과 마감일을 갱신하고 고객 의사와 다음 행동을 기록합니다.', ['pipeline']],
      ['거래 담당자 → 영업관리자·관리자', '견적 작성과 승인', '품목·금액·유효일을 입력해 승인을 요청합니다. 검토자는 승인하거나 사유를 남겨 반려합니다.', ['quotes']],
      ['거래 담당자', '고객 수락 확인과 수주', '고객 수락을 확인한 후 승인 견적에서 수주를 기록합니다. 거래 종료일이 영업 실적에 반영됩니다.', ['quotes', 'pipeline']],
      ['거래·계약 담당자', '계약 등록과 갱신', '수주 거래에 계약 기간과 갱신 검토일을 등록합니다. 승인 견적을 연결하면 견적 총액을 계약 금액으로 적용합니다.', ['contracts']],
    ];
const packSalesSteps = [
  [
    "영업사원",
    "문의 접수",
    "일반 문의는 첫 연락을 배정합니다. 에코두레 샘플 게시글은 원문 번호로 접수하고, 샘플실 방문 희망은 전화 예약으로 접수합니다.",
    [
      "intake",
      "leads"
    ]
  ],
  [
    "영업사원",
    "샘플 모델 선정",
    "웹 문의의 용기 샘플 신청 접수에서 모델 지정, 모델 추천 요청, 미등록 모델, 맞춤 개발 검토 중 하나를 선택합니다. 미확정 건은 방문·샘플 영업에서 상담 후 모델 확정으로 품목을 지정하고 전달 계획을 등록합니다.",
    ["intake","field-sales"]
  ],
  [
    "영업사원",
    "고객사·방문 상담",
    "리드에서 용기 상담을 시작합니다. 빠른 입력에서 전화·방문 결과와 다음 행동을 저장하고 오늘 할 일에서 확인합니다. 메모는 일정을 유지합니다.",
    [
      "leads",
      "accounts",
      "field-sales",
      "workday"
    ]
  ],
  [
    "영업사원·개발 담당자",
    "후보 샘플 전달",
    "에코두레 신청은 재고와 옵션을 확인해 제공·제외 품목을 기록합니다. 택배는 출고와 수령을, 샘플실은 예약과 실제 전달을 각각 기록합니다. 전달한 파트에서 고객 평가로 이어갑니다.",
    [
      "field-sales",
      "design-flow"
    ]
  ],
  [
    "고객·영업사원",
    "샘플 평가와 채택",
    "빠른 입력에서 몸체나 뚜껑을 선택해 고객 의견을 남깁니다. 샘플 평가에서 밀폐·규격·사용성을 확인하고 파트별 채택, 보류 또는 교체를 기록합니다.",
    [
      "field-sales"
    ]
  ],
  [
    "영업사원·승인자",
    "채택 조합 견적",
    "채택한 조합에서 거래와 견적을 작성합니다. 파이프라인에서 진행 단계를 확인하고 견적·승인에서 박스 수, 낱개 단가와 세액을 검토합니다.",
    [
      "pipeline",
      "quotes"
    ]
  ],
  ["영업사원", "고객 수락 · 발주 대기", "승인 견적에 고객이 동의한 실제 날짜를 기록합니다. 유효기간 안에 수락한 견적은 이후 발주 접수에도 적용됩니다.", ["field-sales", "quotes", "workday"]],
  [
    "영업사원",
    "초도 발주 확정",
    "승인된 용기 견적에서 초도 발주를 등록합니다. 고객이 확정한 품목과 박스 수, 발주 근거, 납품 요청일을 저장하면 거래가 수주로 바뀝니다.",
    [
      "quotes",
      "pack-orders"
    ]
  ],
  [
    "영업사원·지원 담당자",
    "납품 확인과 재주문",
    "발주 상세에서 실제 납품일과 수령 근거를 기록합니다. 같은 조건으로 다시 주문하면 직전 단가를 이어받아 별도 수주로 저장하고, 품질 문의는 해당 발주와 품목에 연결합니다.",
    [
      "pack-orders",
      "tickets"
    ]
  ]
];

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
  'sales-flow': {
    title:'영업 업무 흐름', summary:'문의 고객에게 용기를 제안하고, 채택된 파트를 초도 발주와 재주문까지 추적합니다.',
    steps:packSalesSteps,
    exceptions:[
      ['규격·밀폐 불일치','파트별 변경 사유와 다음 확인일을 기록한 뒤 대체 샘플을 연결합니다.'],
      ['개발 사양 변경','보완 요청 후 다음 시안을 등록하고 전달한 시제품에 고객 확정 근거를 남깁니다.'],
      ['검토 보류·종료','상담 상태와 사유를 기록합니다. 보류 건은 지정한 날짜에 오늘 할 일에 표시됩니다.'],
      ['가격·구성 변경','승인된 견적에서 변경 견적 초안을 만들 수 있습니다. 발주 확정 후 조건이 달라지면 새 상담에서 견적을 작성합니다.']
    ],example:'고객이 채택한 몸체와 뚜껑의 초도 물량을 확정한 뒤 같은 규격으로 재주문을 받습니다.',
    sample:['lead','visit','quote','order','ticket']
  },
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
  'design-flow': {
    title:'맞춤 용기 개발 흐름',summary:'고객 전용 용기의 요구 사양, 도면 판본, 시제품 평가와 고객 확정 근거를 관리합니다.',
    steps:[
      ['영업사원','개발 요청','상담에서 음식, 목표 치수·재질, 개발 담당자와 다음 확인일을 기록합니다.',['field-sales']],
      ['개발 담당자','시안 등록','판본마다 도면 식별자와 변경 사양을 남깁니다.',['field-sales']],
      ['영업·개발 담당자','시제품 평가','전달된 시제품을 선택하고 고객 평가를 받습니다. 보완이 필요하면 사유를 기록하고 새 판본으로 진행합니다.',['field-sales','workday']],
      ['고객·영업사원','고객 확정·견적','확정 근거를 저장하면 해당 시제품이 채택됩니다. 견적에 포함할 파트를 선택합니다.',['field-sales','quotes']],
      ['개발 담당자','금형·양산 준비','금형 진행과 양산 준비 결과를 확정 사양에 이어 기록합니다.',['field-sales']]
    ],exceptions:[['시제품 미전달','상담에서 샘플의 실제 전달을 기록한 후 평가할 시제품을 선택합니다.'],['개발 중단','중단 사유를 보관합니다. 다시 개발할 때에는 새 요청으로 시작합니다.']],
    example:'시제품 뚜껑의 결합력을 보완해 두 번째 시안을 만들고, 고객이 확정한 도면과 시제품을 저장합니다.',sample:['visit','quote']
  },
};

function flowDestination(route) {
  const label = escapeHtml(routes[route]);
  return canOpenWorkspaceMenu(route, data.user)
    ? `<a class="button flow-link" href="#${route}">${label}<span aria-hidden="true">→</span></a>`
    : `<span class="flow-restricted">${label} · 관리자 전용</span>`;
}

function currentFieldCase(progress) {
  const selected = progress?.selected;
  if (selected) {
    const {lead,deal}=selected;
    const quote=deal && data.quotes.find(q=>q.dealId===deal.id);
    return {name:deal?customer(deal.accountId):lead.company,
      lead:lead && [recordLink('lead',lead.id,'접수 리드 보기'),lead.name],
      visit:deal && [recordLink('deal',deal.id,'연결 거래 보기'),deal.name],
      quote:quote && [recordLink('quote',quote.id,'견적 보기'),quote.title]};
  }
  const visit = progress?.visit || data.fieldVisits[0];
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

function businessFlowPage() {
  const route = currentRoute();
  const flow = businessFlows[route];
  if (!canOpenWorkspaceMenu(route, data.user)) return heading(flow.title, '관리자 권한이 필요합니다.');
  const progress = route === 'sales-flow' ? salesProgress() : null;
  const steps = (progress?.steps || flow.steps).map(([actor, title, detail, destinations], index) => `<li class="flow-step"${progress?.activeIndex === index ? ' aria-current="step"' : ''}>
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
