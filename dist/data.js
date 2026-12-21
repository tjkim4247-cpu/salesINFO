const stages = [
  { name: '발굴', color: '#769bdd', probability: 15 },
  { name: '상담', color: '#4776cf', probability: 30 },
  { name: '제안', color: '#6859c3', probability: 50 },
  { name: '협상', color: '#284ca9', probability: 75 },
  { name: '수주', color: '#16805f', probability: 100 },
  { name: '실주', color: '#b65364', probability: 0 },
];
const leadStates = ['신규', '연락 중', '검토 완료'];
const ticketStates = ['접수', '처리 중', '고객 답변 대기', '해결'];
const priorities = ['긴급', '높음', '보통'];
const researchSources = {
  portfolio: 'https://www.salesforce.com/kr/products/',
  sales: 'https://www.salesforce.com/kr/sales/cloud/',
  salesPlans: 'https://www.salesforce.com/sales/pricing/',
  lead: 'https://trailhead.salesforce.com/content/learn/modules/leads_opportunities_lightning_experience/create-and-convert-leads-lightning',
  service: 'https://www.salesforce.com/kr/service/cloud/',
  milestone: 'https://trailhead.salesforce.com/en/content/learn/projects/set-up-case-escalation-entitlements/create-entitlement-process',
  revenue: 'https://www.salesforce.com/sales/revenue-lifecycle-management/',
  field: 'https://www.salesforce.com/kr/service/field-service-management/',
  marketing: 'https://www.salesforce.com/kr/marketing/',
  commerce: 'https://www.salesforce.com/kr/commerce/',
  experience: 'https://help.salesforce.com/s/articleView?id=networks_overview.htm&language=en_US',
  platform: 'https://www.salesforce.com/kr/platform/',
  data: 'https://www.salesforce.com/kr/data/',
  ai: 'https://www.salesforce.com/kr/agentforce/',
  brands: 'https://www.salesforce.com/company/our-brands/',
  operations: 'https://compliance.salesforce.com/en/services',
  industries: 'https://www.salesforce.com/kr/industries/',
};

const featureGroups = [
  { group: '영업·지원', title: 'Sales Cloud / Agentforce Sales', summary: '잠재고객을 고객사와 연락처로 전환하고 계약까지 관리합니다.', links: [['Sales Cloud', 'sales'], ['리드 전환', 'lead'], ['에디션 비교', 'salesPlans']], items: [
    ['리드 접수·배정·전환', '웹 유입, 가져오기, 리드 배정과 평가, 고객사·연락처·거래 전환', '리드 등록·담당자 변경·고객사 연결과 거래 생성', 'MVP'],
    ['고객사·연락처·활동', '고객 관계, 계정 계획, 이메일·통화·미팅 기록', '고객사 상세의 대표 연락처·거래·문의·활동 타임라인', 'MVP'],
    ['기회·파이프라인', '단계·금액·예상 마감·다음 조치, 파이프라인 추적', '보드·목록, 단계 변경, 다음 조치, 수주·실주', 'MVP'],
    ['보고서·매출 예측', '팀·기간별 예측, 대시보드, 파이프라인 검사', '현황 집계 및 단계별 고정 확률로 가중 전망 계산', 'MVP'],
    ['영업 생산성·조직 운영', '이메일 동기화, 케이던스, 코칭, 담당 구역과 실적 목표·보상', '메일·캘린더 연결 후 활동 계획과 목표 관리 추가', '업무 확장'],
  ] },
  { group: '영업·지원', title: 'Service Cloud / Agentforce Service', summary: '고객 문의를 담당자에게 전달하고 처리 이력과 응답 기한을 관리합니다.', links: [['Service Cloud', 'service'], ['응답 기한 규칙', 'milestone']], items: [
    ['케이스·상담원 콘솔', '접수·분류·배정·처리·해결, 고객 360도 보기', '티켓 등록·처리 상태·우선순위·담당자·고객사 연결', 'MVP'],
    ['응답 기한·에스컬레이션', '고객 지원 조건과 최초 응답·해결 기한, 업무시간 규칙', '기한 표시부터 시작해 SLA 계산·알림·재배정 추가', '업무 확장'],
    ['옴니채널·지식·셀프서비스', '메일·채팅·음성 등 채널 라우팅, 도움말 문서와 고객 포털', '공용 메일함 연동과 FAQ부터 순차 적용', '업무 확장'],
    ['상담센터·품질 운영', '상담원 지원, 관리자 감독, 인력과 서비스 품질 관리', '응답 시간과 재오픈율을 정의하고 상담 채널별 도입 검토', '별도 범위'],
  ] },
  { group: '업무 확장', title: 'Revenue Cloud / Agentforce Revenue Operations', summary: '견적에서 계약·주문·청구·갱신으로 이어지는 매출 업무를 연결합니다.', links: [['Revenue Cloud', 'revenue']], items: [
    ['상품·가격·견적', '상품 구성, 가격표, 번들, 할인 규칙과 CPQ', '상품 목록·기본 견적 PDF·할인 승인부터 적용', '업무 확장'],
    ['계약·주문·청구', '계약 조건, 구독, 변경·갱신, 주문 및 청구', '거래에 계약 버전·갱신일 연결, 회계·ERP 주문 연계', '업무 확장'],
    ['복합 과금', '구독과 사용량에 따른 과금 정책', '정산 책임·재처리 규칙·원장 연계 정의', '별도 범위'],
  ] },
  { group: '업무 확장', title: 'Field Service and Operations', summary: '지원 요청이 현장 방문으로 이어질 때 작업과 자원을 관리합니다.', links: [['Field Service', 'field']], items: [
    ['작업 지시·일정·배차', '작업 주문, 차량·기술자·기술 조건·방문 일정, 배정 최적화', '고객사·티켓에 작업 지시와 방문 일정 연결', '별도 범위'],
    ['현장 앱·자산 관리', '기술자 모바일 작업, 현장 기록, 자산과 부품 관리', '설치 장비 및 방문 결과 기록부터 검토', '별도 범위'],
  ] },
  { group: '업무 확장', title: 'Marketing Cloud / Agentforce Marketing', summary: '캠페인으로 고객을 유입시키고 여정과 전환을 측정합니다.', links: [['Marketing Cloud', 'marketing'], ['마케팅 제품 분류', 'operations']], items: [
    ['세그먼트·고객 여정', '대상 그룹, 행동 트리거, 이메일·SMS, 개인화·동의 관리', '리드 유입 출처 수집 후 동의와 발송 도구 연동', '업무 확장'],
    ['B2B 마케팅·분석', 'Account Engagement 리드 육성, 캠페인 분석과 기여도', '캠페인 ID에 연결된 기회·수주액 집계', '업무 확장'],
  ] },
  { group: '업무 확장', title: 'Commerce Cloud / Agentforce Commerce', summary: '온라인과 매장에서 주문이 생성되고 이행되는 과정을 관리합니다.', links: [['Commerce Cloud', 'commerce']], items: [
    ['B2B·B2C 스토어', '상품 검색·추천, 카탈로그, 가격, 장바구니·결제', '기존 쇼핑몰의 고객·주문 식별자 연결', '별도 범위'],
    ['주문 관리·POS', '주문 이행, 매장 운영과 반품 관리', 'CRM 고객 화면에 주문·환불 상태 조회', '별도 범위'],
  ] },
  { group: '업무 확장', title: 'Experience Cloud / 파트너', summary: '고객과 파트너에게 CRM 데이터에 연결되는 전용 웹 경험을 제공합니다.', links: [['Experience Cloud', 'experience'], ['제품·파트너 목록', 'portfolio']], items: [
    ['고객 포털', '케이스 등록·조회, 도움말, 지원 커뮤니티', '고객별 로그인, 소속 고객사의 케이스 조회', '업무 확장'],
    ['파트너 포털', '리셀러 협업, 공유 레코드와 채널 영업', '파트너별 접근 권한과 거래 등록 규칙 정의', '별도 범위'],
  ] },
  { group: '플랫폼·운영', title: 'Salesforce Platform / Headless 360', summary: '공통 CRM 데이터, 앱 개발, 자동화, 보안과 연결을 제공합니다.', links: [['Salesforce Platform', 'platform'], ['플랫폼 서비스 범위', 'operations']], items: [
    ['데이터 모델·앱 개발', '맞춤 객체·필드, 화면 빌더, Apex·Lightning 컴포넌트, API', '관계형 고객 모델, 웹 UI, 서버 API부터 구축', '운영 필수'],
    ['자동화·확장 생태계', 'Flow, 승인, 이벤트 기반 연결, AppExchange 확장', '담당자 배정·기한 알림을 규칙으로 적용하고 실행 이력 보관', '업무 확장'],
    ['보안·운영', '조직과 역할별 공유, 필드 권한, 감사·백업, 샌드박스', '서버 권한 검사와 감사 이벤트, 백업·복구 검증', '운영 필수'],
  ] },
  { group: '플랫폼·운영', title: 'Data 360 · Informatica', summary: '여러 시스템의 고객 데이터를 통합하고 품질과 접근을 관리합니다.', links: [['Data 360', 'data'], ['Informatica 서비스', 'operations']], items: [
    ['고객 데이터 통합', '데이터 수집·매핑, ID 통합, 통합 프로필, 제로 카피 접근', '고객 식별자를 관리하고 CSV 이관 중 중복을 확인', '운영 필수'],
    ['데이터 활성화·거버넌스', '세그먼트 실행, 데이터 품질·카탈로그와 조직 간 관리', '외부 데이터 품질·접근 정책·동기화 계약 설계', '별도 범위'],
  ] },
  { group: '플랫폼·운영', title: 'Agentforce · Einstein', summary: 'CRM 정보와 업무 도구를 바탕으로 사용자와 고객의 업무를 지원합니다.', links: [['Agentforce', 'ai'], ['AI 서비스 범위', 'operations']], items: [
    ['생성·예측 AI', '상담 요약, 영업 후속 초안, 리드 점수나 거래 신호', '권한이 있는 기록에서 요약·답변 초안 생성', '업무 확장'],
    ['AI 에이전트', '도구 실행, 업무 상태 변경, 사용자 인계, 배포·모니터링', '외부 발송·정보 변경에 사용자 승인과 감사 기록 적용', '별도 범위'],
  ] },
  { group: '플랫폼·운영', title: 'Tableau', summary: '여러 데이터를 분석하고 영업·서비스 지표를 공유합니다.', links: [['Tableau 제품·브랜드', 'brands'], ['Tableau 제공 형태', 'operations']], items: [
    ['대화형 시각화와 BI', '데이터 원본 연결, 셀프서비스 탐색, 공유·임베딩', 'CRM 내부 집계부터 만들고 교차 데이터 분석 때 BI 연동', '업무 확장'],
    ['지표 및 접근 관리', '관리되는 지표 정의, Tableau Cloud·Server·Next', '매출·응답률 정의와 집계 대상 권한을 먼저 확정', '별도 범위'],
  ] },
  { group: '플랫폼·운영', title: 'MuleSoft · Slack', summary: '외부 시스템과 업무 팀이 CRM의 변경 내용을 활용하게 합니다.', links: [['Salesforce 브랜드', 'brands'], ['MuleSoft·Slack 서비스', 'operations']], items: [
    ['API·시스템 통합', 'MuleSoft Anypoint 연결, API 관리, 프로세스 통합', 'ERP·메일·웹 문의 연결에 인증·중복 방지·재시도 적용', '업무 확장'],
    ['협업', 'Slack 채널·메시지, 업무 알림, 앱과 에이전트 연동', '중요 거래와 지연 티켓을 담당 팀 채널에 알림', '업무 확장'],
  ] },
  { group: '플랫폼·운영', title: 'Heroku · Own · Hyperforce', summary: '앱 실행과 CRM 데이터 보호를 지원하는 운영 기반입니다.', links: [['공식 서비스 목록', 'operations'], ['Heroku 제품', 'brands']], items: [
    ['앱 실행·클라우드 인프라', 'Heroku 앱 빌드·실행과 Hyperforce 인프라', '운영·검증 환경, 배포 파이프라인, 모니터링 설계', '운영 필수'],
    ['백업·복구', 'Own 계열의 데이터 백업과 복구', '정기 DB 백업과 실제 복구 훈련', '운영 필수'],
  ] },
  { group: '업무 확장', title: 'Industries · Net Zero Cloud', summary: '산업별 데이터와 프로세스 및 지속가능성 업무에 특화된 기능입니다.', links: [['산업별 솔루션', 'industries'], ['Net Zero Cloud', 'portfolio']], items: [
    ['산업별 솔루션', '금융·헬스케어·제조·공공 등 업종별 데이터 모델과 업무 흐름', '목표 업종을 정하고 필요한 필드·승인·연동 선별', '별도 범위'],
    ['지속가능성 관리', '배출량과 지속가능성 데이터 관리·보고', '담당 조직 및 산정·공시 범위를 별도 정의', '별도 범위'],
  ] },
  { group: '플랫폼·운영', title: 'Starter·Pro Suites · Customer Success', summary: '여러 모듈을 묶은 상품과 도입·지원 서비스를 제공합니다.', links: [['제품군·서비스', 'portfolio'], ['세일즈 상품 구성', 'salesPlans']], items: [
    ['통합 패키지', 'Sales·Service·Marketing·Commerce 등 일부 기능을 묶은 에디션', '기능 매핑으로 자사 우선순위와 배포 단계 결정', '별도 범위'],
    ['성공 지원', '도입 지원, 학습 자료, 고객 지원 플랜과 파트너 생태계', '관리자 교육·업무 매뉴얼·서비스 소유자 지정', '운영 필수'],
  ] },
];

