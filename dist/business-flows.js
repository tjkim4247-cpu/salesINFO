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
      ['거래가 무산됐을 때', '파이프라인에서 ‘거래 무산’을 선택하고 종료 메모에 사유를 기록합니다.'],
    ],
    example: '정기 공급 문의를 일반 거래로 전환합니다. 견적 수락 후 계약을 체결하고 갱신 검토일에 맞춰 후속 업무를 등록합니다.',
    sample: ['lead', 'deal', 'quote', 'contract'],
  },
};

const workspaceFlows = {
  overview: {
    title: '영업 현황', icon: 'panels-top-left',
    path: ['조회 조건', '실적 확인', '우선순위 결정'],
    steps: [
      ['영업사원·영업관리자', '조회 범위 선택', '담당자 범위와 수주액 집계 월을 선택합니다. 팀 실적은 같은 월을 기준으로 담당자별 수주액을 비교합니다.', ['overview']],
      ['영업사원', '진행 거래와 수주 실적 확인', '진행 중인 거래와 월간 수주액을 확인합니다. 마감이 가까운 거래를 열어 마감일과 다음 행동을 점검합니다.', ['overview', 'pipeline']],
      ['영업사원·영업관리자', '먼저 연락할 고객 결정', '첫 연락을 기다리는 신규 리드와 응답 기한이 임박한 지원 티켓을 확인합니다. 오늘 처리할 건은 ‘오늘 할 일’에서 시작합니다.', ['leads', 'tickets', 'workday']],
    ],
    exceptions: [
      ['실적이 예상과 다를 때', '담당자와 집계 월을 다시 확인하고 해당 거래의 단계와 수주일을 대조합니다.'],
      ['다음 일정이 없을 때', '거래나 리드를 열어 다음에 할 일을 정하고 담당자와 기한을 지정합니다.'],
    ],
    example: '신규 샘플 문의와 견적 회신 대기가 함께 있으면 첫 연락 기한을 확인한 뒤 오늘의 연락 순서를 정합니다.',
    sample: ['lead', 'visit'],
  },
  workday: {
    title: '오늘 할 일', icon: 'list-checks',
    path: ['대상 선택', '마감 확인', '업무 처리', '결과 확인'],
    steps: [
      ['각 업무 담당자', '오늘 처리할 업무 찾기', '‘내 업무’에서 업무 유형을 고릅니다. 영업관리자는 ‘팀 전체’로 전환해 담당자별 일정을 살펴봅니다.', ['workday']],
      ['각 업무 담당자', '기한 경과와 오늘 마감 확인', '목록에서 기한이 지난 건부터 확인합니다. 여러 날의 일정을 조정할 때는 캘린더에서 날짜별 업무를 비교합니다.', ['workday']],
      ['각 업무 담당자', '원본에서 처리 결과 기록', '대상 업무를 열어 고객에게 연락하거나 샘플 평가 결과를 기록합니다. 견적 승인 요청은 승인 담당자가 견적 내용을 검토합니다.', ['workday', 'field-sales', 'quotes']],
      ['각 업무 담당자', '완료 여부와 다음 일정 확인', '처리가 끝난 후속 업무는 완료하고 완료 목록에서 결과를 확인합니다. 추가 연락이 필요하면 새 업무와 기한을 정합니다.', ['workday', 'followups']],
    ],
    exceptions: [
      ['연락이 닿지 않을 때', '연락을 시도한 결과를 원본에 남기고 대기 중인 업무의 기한을 다음 연락일로 변경합니다.'],
      ['완료를 잘못 눌렀을 때', '완료한 후속 업무에서 ‘다시 대기로’를 누르고 다음 기한을 확인합니다.'],
    ],
    example: '오늘 평가 예정인 뚜껑 샘플을 확인합니다. 고객이 누수 시험을 하루 더 요청하면 연락 기한을 내일로 옮깁니다.',
    sample: ['visit'],
  },
  followups: {
    title: '후속 업무', icon: 'clipboard-check',
    path: ['원본 연결', '담당자·기한 지정', '진행 관리', '완료'],
    steps: [
      ['업무 요청자', '업무를 시작한 기록 연결', '리드·고객사·거래·상담에서 업무를 추가하거나 ‘후속 업무 추가’를 눌러 ‘연결할 기록’을 선택합니다.', ['followups', 'accounts']],
      ['업무 요청자', '할 일과 책임자 지정', '업무명에 고객에게 확인할 내용을 적고 담당자와 기한을 지정해 저장합니다. 담당자는 ‘오늘 할 일’에서 일정을 확인합니다.', ['followups', 'workday']],
      ['담당자·영업관리자', '일정 변경과 인수인계', '직접 등록한 업무는 대기 상태에서 ‘업무 수정’으로 기한을 조정합니다. 영업관리자가 담당자를 바꾸면 ‘변경 이력’에서 이전 값을 확인할 수 있습니다.', ['followups', 'workday']],
      ['업무 담당자', '결과를 남기고 완료 처리', '연결된 원본에 고객 답변과 처리 결과를 남깁니다. 완료 처리 후 추가 조치가 있으면 같은 원본에 다음 업무를 등록합니다.', ['followups']],
    ],
    exceptions: [
      ['웹 문의 첫 연락 변경', '전환 전 웹 문의의 첫 연락 기한이나 담당자를 바꾸면 연결된 리드의 다음 연락일이나 담당자도 함께 바뀝니다.'],
      ['샘플 평가가 남았을 때', '평가가 필요한 업무는 연결된 상담에서 파트별 고객 평가를 먼저 기록합니다.'],
    ],
    example: '샘플 전달 후 ‘몸체·뚜껑 밀폐 시험 결과 확인’을 등록합니다. 고객이 채택하면 평가를 기록하고 견적 전달 업무를 이어서 추가합니다.',
    sample: ['visit', 'quote'],
  },
  weekly: {
    title: '주간 영업회의', icon: 'calendar-days',
    path: ['주간 비교', '회의록 저장', '업무 배정', '확정·공유'],
    steps: [
      ['영업관리자·영업팀', '이번 주와 지난주 실적 비교', '회의 주차를 선택하고 신규 리드와 수주·거래 무산 건수를 비교합니다. 건수를 눌러 해당 실적에 포함된 기록을 확인합니다.', ['weekly', 'reports']],
      ['회의 기록자', '논의 내용과 결정 사항 저장', '실적 변동 사유와 합의한 조치를 ‘논의 내용과 결정 사항’에 적고 ‘회의록 저장’을 누릅니다.', ['weekly']],
      ['영업관리자·영업팀', '결정 사항별 후속 업무 배정', '‘현재 후속 업무’에서 이월된 건을 먼저 확인합니다. 새 결정 사항은 ‘업무 추가’에서 담당자와 기한을 지정합니다.', ['weekly', 'followups']],
      ['관리자', '회의 자료 확정과 공유', '‘실적·회의록 확정’에서 내용을 검토한 뒤 ‘확정하여 보관’을 누릅니다. 확정 시점의 실적과 업무는 회의 화면과 엑셀에서 확인합니다.', ['weekly']],
    ],
    exceptions: [
      ['미완료 업무 이월', '지난주의 대기 업무는 자동 이월됩니다. 기존 업무에서 기한을 바꾸고, 완료·취소 이력은 등록한 주에서 확인합니다.'],
      ['중복 의심', '업무명·담당자·기한이 같으면 기존 업무를 먼저 확인합니다. 다른 일일 때만 별도로 등록하고 중복 건은 비교 후 취소합니다.'],
      ['회의 확정 후 변경', '담당자와 기한은 현재 후속 업무에서 변경합니다. 확정 자료에는 회의 당시 값이 남습니다.'],
    ],
    example: '첫 발주를 받은 주의 회의에서 수주 내역을 확인하고, 다음 생산 일정에 맞춰 재주문 연락을 배정합니다.',
    sample: ['order', 'meeting'],
  },
};

const operationsFlows = {
  tickets: {
    title: '지원 티켓', icon: 'ticket',
    path: ['문의 접수', '담당자 배정', '첫 응대', '해결 확인'],
    steps: [
      ['접수 담당자', '고객 문의와 발주 품목 연결', '‘티켓 접수’에서 고객사와 문의 내용을 입력합니다. 납품·품질 문제는 ‘발주에서 문의 접수’로 시작해 발주와 문의 대상 품목을 지정합니다.', ['tickets', 'pack-orders']],
      ['접수 담당자·영업관리자', '우선순위와 응답 기한 지정', '문의 구분과 우선순위를 정하고 담당자와 응답 기한을 지정합니다. 담당자는 ‘미해결’ 목록에서 응답 기한을 확인합니다.', ['tickets']],
      ['티켓 담당자', '첫 응대 시각과 진행 상황 기록', '고객에게 연락한 뒤 ‘첫 응대 기록’을 체크하고 저장합니다. 조사 중이면 ‘처리 중’, 고객 확인이 필요하면 ‘고객 답변 대기’로 관리합니다.', ['tickets', 'alerts']],
      ['티켓 담당자', '해결 내용과 후속 조치 확인', '고객에게 안내한 조치를 ‘해결 내용’에 적고 처리 상태를 ‘해결’로 저장합니다. 교환품 도착 등 추가로 확인할 일은 후속 업무로 등록합니다.', ['tickets', 'followups']],
    ],
    exceptions: [
      ['응답 기한 임박 또는 경과', '첫 응대 기한이 60분 이하로 남았거나 이미 지난 티켓은 업무 알림에서 확인합니다. 처리가 어려우면 영업관리자에게 재배정을 요청합니다.'],
      ['원인 확인이 필요할 때', '문의 대상 품목과 현장 사진을 확인합니다. 고객에게 요청한 자료와 다음 연락 일정을 남깁니다.'],
    ],
    example: '납품한 용기의 누수 문의를 발주에 연결합니다. 몸체와 뚜껑의 조합을 확인하고 교환 결과를 기록합니다.',
    sample: ['account', 'order', 'ticket'],
  },
  activities: {
    title: '활동 기록', icon: 'clock3',
    path: ['대상 확인', '활동 기록', '이력 조회', '후속 조치'],
    steps: [
      ['업무 담당자', '고객과 이전 상담 확인', '고객사에서 최근 활동을 읽고 이번 연락과 관련된 거래나 지원 티켓을 엽니다.', ['accounts', 'pipeline', 'tickets']],
      ['업무 담당자', '고객과 나눈 내용 기록', '방문 상담은 상담 이력에 남깁니다. 지원 티켓에서는 ‘활동 추가’를 열고 유형, 활동 시각, 고객 요청과 안내 내용을 입력합니다.', ['field-sales', 'tickets']],
      ['업무 담당자·영업관리자', '기록자별 활동 이력 확인', '‘활동’에서 기록자를 선택합니다. 고객사와 활동 시각을 기준으로 상담 내용과 변경 이력을 확인합니다.', ['activities']],
      ['인계 담당자', '다음 담당자에게 업무 전달', '고객에게 약속한 조치를 원본 기록에 연결하고 담당자와 기한을 지정합니다. 인수자는 이전 답변을 확인한 뒤 고객에게 연락합니다.', ['followups', 'workday']],
    ],
    exceptions: [
      ['나중에 입력한 상담', '활동 시각에는 고객을 실제로 만났거나 통화한 시간을 입력합니다. 목록에서 등록 시각과 구분해 확인할 수 있습니다.'],
      ['같은 고객의 문의가 여러 건일 때', '문의 제목과 발주 품목을 대조해 해당 티켓에 답변을 남깁니다.'],
    ],
    example: '파손 수량을 확인한 전화 내용을 티켓에 남기고, 다음 담당자에게 교환품 출고 안내를 맡깁니다.',
    sample: ['account', 'ticket'],
  },
  reports: {
    title: '운영 리포트', icon: 'chart-no-axes-combined',
    path: ['집계 범위', '영업 성과', '응대 품질', '개선 과제'],
    steps: [
      ['영업관리자', '조회 월과 담당자 선택', '운영 리포트에서 확인할 월과 담당자를 선택합니다. ‘지표 집계 기준’에서 각 지표에 포함되는 기록을 확인합니다.', ['reports']],
      ['영업관리자', '리드 전환과 수주 실적 검토', '경영 종합 현황에서 수주액과 미발주 건을 확인합니다. 영업 전환 분석과 제품·샘플 분석에서 지표를 누른 뒤 고객사를 선택하면 집계 근거, 다음 업무와 상세 영업 이력을 볼 수 있습니다.', ['reports', 'leads', 'pipeline']],
      ['서비스 담당자·영업관리자', '재구매와 고객 응대 확인', '고객사 분석에서 발주 감소와 재주문 연락일을 봅니다. 담당자별 분석과 납품·품질 분석에서 기한이 지난 업무, 첫 응대 지연과 문의 후 재주문 여부를 확인합니다.', ['reports', 'tickets']],
      ['영업관리자·영업팀', '개선 과제와 확인일 지정', '주간 영업회의에서 개선할 항목을 정합니다. 후속 업무에 담당자와 기한을 지정하고 다음 회의에서 결과를 확인합니다.', ['weekly', 'followups']],
    ],
    exceptions: [
      ['비율을 비교할 때', '대상 건수가 적으면 한 건의 영향이 큽니다. 비율과 함께 전환·수주 건수와 응대 판정 대상을 확인합니다.'],
      ['지연 건수가 다를 때', '리포트의 집계 월과 담당자를 확인합니다. 이미 늦게 응대한 티켓은 현재 응답을 기다리는 목록에서 빠집니다.'],
    ],
    example: '이번 달 첫 응대 지연 건을 검토한 뒤, 담당자가 외근할 때 긴급 문의를 인계할 사람을 회의에서 정합니다.',
    sample: ['ticket', 'meeting'],
  },
  admin: {
    title: '데이터·계정 관리', icon: 'settings',
    path: ['파일 준비', '검토·이관', '기록·백업', '계정 관리'],
    steps: [
      ['관리자', '고객사·리드 파일 준비', '운영 관리에서 기록 유형을 고르고 ‘CSV 양식 받기’를 누릅니다. 한 파일에 최대 100행을 작성하고 UTF-8로 저장합니다.', ['admin']],
      ['관리자', '가져올 내용 검토와 적용', '파일을 선택하고 ‘미리보기’에서 오류와 중복을 확인합니다. 잘못된 행을 수정한 뒤 미리보기를 다시 실행하고 가져옵니다.', ['admin']],
      ['관리자', '작업 결과 확인과 백업', '‘관리자 작업 기록’에서 가져오기 결과를 확인합니다. ‘복구용 백업 받기’로 저장한 파일은 접근이 제한된 위치에 보관합니다.', ['admin']],
      ['관리자', '사용자 등록과 권한 확인', '사용자 관리에서 업무 이메일과 역할을 확인해 계정을 등록합니다. 담당 업무가 달라지면 역할과 담당 기록을 함께 점검합니다.', ['staff']],
    ],
    exceptions: [
      ['중복 데이터', '중복 행은 가져올 때 건너뜁니다. 기존 고객사나 리드의 내용을 먼저 확인합니다.'],
      ['담당자 퇴사 또는 이동', '미완료 티켓과 후속 업무를 확인하고 새 담당자에게 재배정한 뒤 기존 계정을 중지합니다.'],
    ],
    example: '신규 거래처 목록을 가져온 뒤 작업 기록에서 등록 건수를 확인하고, 새 영업사원에게 맡길 고객사를 정합니다.',
    sample: [],
  },
};

const referenceFlows = {
  catalog: {
    title: '품목·용기 규격', icon: 'package',
    path: ['분류·단위 준비', '품목 등록', '용기 규격 설정', '샘플 확인'],
    steps: [
      ['관리자', '품목 분류와 판매 단위 준비', '목록에서 기존 분류와 단위를 확인합니다. 필요한 값이 없으면 분류명과 단위명을 각각 등록합니다.', ['catalog-categories', 'catalog-units']],
      ['관리자', '품목과 기본 판매 단가 등록', '‘품목 등록’에서 품목 코드와 품목명을 입력합니다. 분류와 판매 단위를 선택하고 기본 판매 단가를 원 단위로 입력합니다.', ['catalog-items']],
      ['관리자', '용기 규격과 샘플 제공 여부 설정', '등록한 품목을 열고 ‘용기 규격·샘플 설정’을 누릅니다. 제품 모델, 파트, 호환 그룹, 재질·치수·색상, 박스 입수와 샘플 제공 여부를 지정합니다.', ['catalog-items']],
      ['영업사원', '상담에서 샘플 조합 확인', '방문·샘플 영업에서 제품 모델을 선택합니다. 고객이 원하는 몸체와 뚜껑을 함께 선택할 수 있는지 확인합니다.', ['field-sales']],
    ],
    exceptions: [
      ['판매 단위가 없을 때', '품목 등록에는 판매 단위가 필요합니다. 판매 단위 마스터에서 사용할 단위를 먼저 등록합니다.'],
      ['샘플 후보에 보이지 않을 때', '품목 사용 상태와 샘플 제공 여부를 확인하고 제품 모델과 호환 그룹을 대조합니다.'],
    ],
    example: '도시락 용기의 몸체와 뚜껑을 각각 품목으로 등록합니다. 같은 모델에서 함께 쓸 수 있는 두 파트를 연결하고 샘플 후보를 확인합니다.',
    sample: ['visit'],
  },
  prices: {
    title: '단가·변경 이력', icon: 'tags',
    path: ['품목 조회', '단가 변경', '이력 확인', '견적 확인'],
    steps: [
      ['관리자', '변경 대상과 판매 단위 확인', '단가 관리에서 품목 코드나 품목명으로 검색합니다. 변경할 품목의 판매 단위와 현재 기본 판매 단가를 대조합니다.', ['catalog-prices']],
      ['관리자', '개별 또는 일괄 단가 변경', '한 품목은 ‘단가 수정’에서 원 단위로 입력합니다. 여러 품목은 ‘품목 엑셀 다운로드’ 후 파일을 수정하고 ‘엑셀 일괄 변경’에서 미리 봅니다.', ['catalog-prices']],
      ['관리자', '변경 전후 값 확인', '적용 후 품목의 ‘변경 이력’에서 이전 단가와 새 단가를 확인합니다. 여러 품목의 변경자와 변경 시각은 전체 이력에서 비교합니다.', ['catalog-history', 'catalog-prices']],
      ['영업사원', '새 견적의 품목 단가 확인', '견적에 새로 추가한 품목의 기본 판매 단가와 수량을 확인합니다. 고객에게 안내할 금액은 견적의 단가와 총액을 기준으로 검토합니다.', ['quotes']],
    ],
    exceptions: [
      ['저장된 견적', '이미 저장한 견적의 품목에는 저장 당시 단가가 남습니다. 새 단가를 안내할 때는 견적 버전도 확인합니다.'],
      ['엑셀 확인 오류', '미리보기에서 문제가 있는 행을 찾아 품목 코드, 단가와 사용 상태를 수정한 뒤 다시 확인합니다.'],
    ],
    example: '뚜껑 단가가 바뀌면 전체 품목 변경 이력에서 적용 금액을 확인하고, 기존 견적과 새 견적의 뚜껑 단가를 비교합니다.',
    sample: ['quote'],
  },
  contacts: {
    title: '직책·담당 업무', icon: 'contact',
    path: ['직책 등록', '담당 업무 등록', '연락처 연결'],
    steps: [
      ['관리자', '공통으로 쓸 직책 등록', '직책 마스터에서 같은 명칭이 있는지 확인하고 필요한 직책을 등록합니다. 대표 연락처와 추가 연락처에서 함께 사용합니다.', ['contact-positions']],
      ['관리자', '추가 연락처의 담당 업무 등록', '구매, 품질 검토, 물류 등 고객사에서 맡은 일을 담당 업무 마스터에 등록합니다.', ['contact-duties']],
      ['영업사원', '고객사별 연락처에 적용', '고객사의 대표 연락처에 직책을 선택합니다. 추가 연락처에는 직책과 담당 업무를 함께 지정해 문의별 연락 대상을 구분합니다.', ['accounts']],
    ],
    exceptions: [
      ['담당 업무 항목이 없을 때', '담당 업무는 추가 연락처에서 선택합니다. 대표 연락처에는 직책을 지정합니다.'],
      ['기존 명칭을 쓰지 않을 때', '사용 중지하면 신규 등록 목록에서 빠집니다. 기존 연락처에서는 저장한 값을 확인할 수 있습니다.'],
    ],
    example: '구매팀 과장에게 견적을 전달하고 품질팀 대리에게 샘플 평가를 요청할 수 있도록 두 연락처의 담당 업무를 구분합니다.',
    sample: ['account'],
  },
  quick: {
    title: '빠른 입력', icon: 'clipboard-check',
    path: ['노출 조건', '문구·행동 설정', '미리보기·저장', '상담 적용'],
    steps: [
      ['관리자', '버튼 이름과 표시 조건 지정', '빠른 입력 마스터에서 ‘항목 등록’을 누릅니다. 버튼 이름을 정하고 노출 단계, 접촉 경로와 관련 파트를 선택합니다.', ['quick-templates']],
      ['관리자', '상담 문구와 다음 행동 설정', '기본 상담 문구를 작성하고 추천할 다음 행동, 추천 연락일과 저장 후 안내할 업무를 선택합니다.', ['quick-templates']],
      ['관리자', '영업사원 화면 미리보기', '미리보기에서 문구, 다음 행동과 연락일을 확인하고 ‘마스터 저장’을 누릅니다. 변경한 내용은 이력에서 확인합니다.', ['quick-templates']],
      ['영업사원', '상담에 적용하고 다음 일정 확인', '해당 상담 단계에서 빠른 입력 버튼을 선택합니다. 실제 고객 답변에 맞게 내용을 수정해 저장하고 연결된 후속 업무를 확인합니다.', ['field-sales', 'followups']],
    ],
    exceptions: [
      ['버튼이 보이지 않을 때', '항목의 사용 상태와 노출 단계, 접촉 경로, 관련 파트가 현재 상담과 일치하는지 확인합니다.'],
      ['추천 일정과 고객 약속이 다를 때', '상담을 저장하기 전에 다음 행동과 연락일을 고객과 합의한 내용으로 조정합니다.'],
    ],
    example: '‘샘플 수령 확인’ 버튼에 평가 일정 문의 문구를 등록합니다. 영업사원은 통화 중에 정한 날짜로 다음 연락일을 조정합니다.',
    sample: ['visit'],
  },
  email: {
    title: '견적 이메일', icon: 'mail',
    path: ['공용 문구 등록', '기본 지정', '견적 미리보기'],
    steps: [
      ['관리자', '공용 제목과 본문 작성', '‘템플릿 등록’에서 템플릿 이름, 이메일 제목과 본문을 작성합니다. 고객사와 견적마다 달라지는 값은 화면의 치환 항목을 확인합니다.', ['quote-email-templates']],
      ['관리자', '기본 템플릿 지정', '자주 쓰는 문구에서 ‘기본으로 지정’을 누릅니다. 사용 중인 템플릿 하나만 기본으로 지정할 수 있고 ‘해제’로 자동 적용을 끌 수 있습니다.', ['quote-email-templates']],
      ['영업사원', '승인된 견적에서 적용 결과 확인', '견적의 이메일 발송 화면에서 수신자, 제목과 본문을 확인합니다. ‘발송할 PDF 미리보기’에서 품목과 금액을 대조합니다.', ['quotes']],
    ],
    exceptions: [
      ['기본 문구가 적용되지 않을 때', '템플릿의 사용 상태와 기본 지정을 확인합니다. 표준 안내 문구가 표시됐다면 고객에게 필요한 내용을 보완합니다.'],
      ['고객별 조건이 다를 때', '해당 견적의 이메일에서 납기와 요청 사항을 수정하고 공용 문구는 유지합니다.'],
    ],
    example: '샘플 채택 후 첫 견적에 사용할 문구를 지정합니다. 승인된 견적에서 고객사명과 수신자, 첨부할 PDF를 확인합니다.',
    sample: ['quote'],
  },
  routing: {
    title: '웹 문의 배정', icon: 'shuffle',
    path: ['기본 담당자', '유형별 배정', '리드 확인', '첫 연락'],
    steps: [
      ['관리자', '기본 담당자 선택', '웹 문의 배정 규칙에서 유형별 담당자를 지정하지 않은 문의를 받을 기본 담당자를 선택합니다.', ['inquiry-routing']],
      ['관리자', '문의 유형별 담당자 지정', '문의 유형마다 담당자를 선택하고 ‘배정 규칙 저장’을 누릅니다. 기본 담당자가 처리할 유형은 기본 배정으로 둡니다.', ['inquiry-routing']],
      ['접수 담당자', '접수된 리드와 담당자 확인', '웹 문의를 접수하면 리드가 생성됩니다. 리드에서 회사명과 연락처, 문의 내용과 배정된 담당자를 확인합니다.', ['intake', 'leads']],
      ['영업사원', '첫 연락과 후속 일정 관리', '첫 연락 업무를 열어 고객의 요청을 확인합니다. 연락 결과를 기록하고 필요한 상담이나 샘플 전달 일정을 정합니다.', ['followups', 'workday']],
    ],
    exceptions: [
      ['담당자를 지정하지 않은 유형', '해당 유형의 담당자가 없으면 기본 담당자에게, 기본 담당자도 없으면 관리자에게 자동 배정됩니다.'],
      ['접수 후 인수인계', '이미 접수된 건은 리드의 담당자를 확인합니다. 전환 전 첫 연락 업무를 재배정하면 리드 담당자도 변경됩니다.'],
    ],
    example: '웹으로 받은 포장 용기 문의가 지정한 영업사원에게 배정됐는지 확인하고, 첫 통화에서 필요한 샘플과 수량을 정합니다.',
    sample: ['webLead'],
  },
};

const businessFlows = {
  'workspace-flow': { title: '워크스페이스 업무 흐름', flows: workspaceFlows },
  'sales-flow': { title: '영업 업무 흐름', flows: salesFlows },
  'operations-flow': { title: '서비스·운영 업무 흐름', flows: operationsFlows },
  'reference-flow': { title: '기준정보 업무 흐름', flows: referenceFlows },
};

function flowDestination(route) {
  if (Object.hasOwn(salesFlows, route)) {
    return `<a class="button flow-link flow-next" href="#sales-flow?flow=${route}">${escapeHtml(salesFlows[route].title)}<span aria-hidden="true">→</span></a>`;
  }
  const label = escapeHtml(routes[route]);
  if (isProposal && proposalHiddenRoutes.has(route)) return `<span class="flow-restricted">${label} · 시안에서 제공하지 않음</span>`;
  return canOpenWorkspaceMenu(route, data.user)
    ? `<a class="button flow-link" href="#${route}">${label}<span aria-hidden="true">→</span></a>`
    : `<span class="flow-restricted">${label} · 관리자 전용</span>`;
}

function flowExample(keys) {
  if (!keys.length) return {};
  if (keys.includes('webLead')) {
    const lead = data.leads.find(item => item.source === '웹 문의');
    return lead ? { name: lead.company, webLead: [recordLink('lead', lead.id, '웹 문의 리드 보기'), lead.name] } : {};
  }
  if (keys.includes('ticket') || keys.includes('order')) {
    const purchases = packAllPurchases();
    const ticketOrders = new Set(data.tickets.map(ticket => ticket.fieldOrderId));
    const linked = keys.includes('ticket') && purchases.find(item => ticketOrders.has(item.id));
    if (!linked && keys.includes('ticket') && data.tickets.length) {
      const ticket = data.tickets[0];
      const name = customer(ticket.accountId);
      return { name, account: [recordLink('account', ticket.accountId, '고객사 보기'), name],
        ticket: [recordLink('ticket', ticket.id, '지원 티켓 보기'), ticket.title] };
    }
    const order = linked || purchases[0];
    if (order) return currentFieldCase({ visit: packVisitById(order.visitId), order });
  }
  const visit = data.fieldVisits.find(item => (!keys.includes('lead') || item.leadId) && (!keys.includes('quote') || item.quoteId));
  return currentFieldCase({ visit: visit || data.fieldVisits[0] });
}

function currentFieldCase({ selected, visit, order: exampleOrder }) {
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
  if (!visit) return {};
  const name = customer(visit.accountId);
  const order = exampleOrder || packPurchases(visit).at(-1);
  const ticket = order && data.tickets.find(t=>t.fieldOrderId===order.id);
  const link=(kind,id,label,detail)=>id && [recordLink(kind,id,label),detail];
  return {name,account:link('account',visit.accountId,'고객사 보기',name),visit:link('pack-visit',visit.id,'상담 이력 보기',visit.purpose),
    lead:link('lead',visit.leadId,'접수 리드 보기',visit.contact),quote:link('quote',visit.quoteId,'채택 견적 보기',visit.purpose),
    order:exampleOrder ? link('pack-purchase',order.id,'발주 상세 보기',order.reference) : order && link('pack-visit',visit.id,'발주 이력 보기',order.reference),
    meeting:order && link('meeting-week',calendarMonday(order.orderedOn),'발주 주간회의 보기',order.orderedOn),
    ticket:ticket && link('ticket',ticket.id,'납품·품질 문의 보기',ticket.title)};
}

function businessFlowNav(route, page, active) {
  const label = page.title.replace(/ 흐름$/, ' 유형');
  return `<nav class="flow-nav" aria-label="${escapeHtml(label)}">${Object.entries(page.flows).map(([key, flow]) =>
    `<a href="#${route}?flow=${key}"${key === active ? ' aria-current="page"' : ''}>${uiIcon(flow.icon)}${escapeHtml(flow.title)}</a>`
  ).join('')}</nav>`;
}

function businessFlowPage() {
  const route = currentRoute();
  const page = businessFlows[route];
  if (!canOpenWorkspaceMenu(route, data.user)) return heading(page.title, '관리자 권한이 필요합니다.');
  const requested = new URLSearchParams(location.hash.split('?', 2)[1]).get('flow');
  const tab = Object.hasOwn(page.flows, requested) ? requested : '';
  const progress = route === 'sales-flow' ? salesProgress(tab) : null;
  const active = progress?.flow || tab || Object.keys(page.flows)[0];
  const flow = page.flows[active];
  const steps = flow.steps.map(([actor, title, detail, destinations], index) => `<li class="flow-step"${progress?.activeIndex === index ? ' aria-current="step"' : ''}>
    <div class="flow-step-meta"><span class="flow-number" aria-hidden="true">${index + 1}</span><span>${escapeHtml(actor)}</span></div>
    <h3>${escapeHtml(title)}</h3><p>${escapeHtml(detail)}</p>
    ${salesStepProgress(progress?.rows[index])}
    <div class="flow-step-links">${destinations.map(flowDestination).join('')}</div>
  </li>`).join('');
  const exceptions = flow.exceptions.map(([title, detail]) => `<div><dt>${escapeHtml(title)}</dt><dd>${escapeHtml(detail)}</dd></div>`).join('');
  const sample = progress ? currentFieldCase(progress) : flowExample(flow.sample);
  const links = flow.sample.map(key => sample[key]).filter(Boolean);
  const caseRecords = links.length ? `<h3 class="subhead">${escapeHtml(sample.name)}</h3><ul class="flow-case-list">${links.map(([link, detail]) =>
    `<li>${link}<span class="row-sub">${escapeHtml(detail)}</span></li>`).join('')}</ul>` : '';
  const content = `<section aria-labelledby="flow-steps-heading" class="flow-sequence">
      <h2 class="subhead" id="flow-steps-heading">${escapeHtml(flow.title)} <span>${flow.steps.length}단계</span></h2>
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
  const summary = flow.path.map(label => `<span class="flow-path-step">${escapeHtml(label)}</span>`).join(' ');
  return `<div class="business-flow">
    ${heading(escapeHtml(page.title), summary)}
    ${businessFlowNav(route, page, active)}
    ${progress?.markup || ''}
    <div class="flow-content">${content}</div>
  </div>`;
}
