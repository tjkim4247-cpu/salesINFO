const stages = [
  { name: '발굴', probability: 15 },
  { name: '상담', probability: 30 },
  { name: '제안', probability: 50 },
  { name: '협상', probability: 75 },
  { name: '수주', probability: 100 },
  { name: '실주', probability: 0 },
];
const leadStates = ['신규', '연락 중', '검토 완료'];
const ticketStates = ['접수', '처리 중', '고객 답변 대기', '해결'];
const priorities = ['긴급', '높음', '보통'];
