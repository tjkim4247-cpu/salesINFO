'use strict';

// The editor and the API use the same stage and sample eligibility rules.
const quickStages = ['전체 상담', '신규 리드', '방문 상담', '샘플 평가 대기', '견적 협의', '발주·납품',
  '발굴','상담','제안','협상','수주','실주'];
const quickChannels = ['전화·방문', '전화 상담', '현장 방문', '이메일', '미팅'];
const quickChannelsForEntry = ['전화 상담','현장 방문','이메일','미팅','메모'];
const quickGuides = ['없음', '용기 상담 시작', '샘플 전달', '샘플 평가', '견적 확인', '발주 확인'];
const quickDays = ['', '0', '1', '3', '7'];

function quickStage(kind, row, ordered, samples) {
  if (kind === 'deal') return row.stage;
  if (kind === 'lead') return '신규 리드';
  if (ordered) return '발주·납품';
  if (row.quoteId) return '견적 협의';
  if (samples.some(s => s.deliveredOn && ['평가 대기', '보류', '변경 요청'].includes(s.status))) return '샘플 평가 대기';
  return '방문 상담';
}

function quickEligible(template, stage, channel) {
  return template.active && (template.stage === '전체 상담' || template.stage === stage)
    && (template.channel === channel || (template.channel === '전화·방문' && ['전화 상담','현장 방문'].includes(channel)));
}

function quickSampleMatches(template, sample) {
  if (template.part && sample.spec.part !== template.part) return false;
  return template.guide !== '샘플 평가' || Boolean(sample.deliveredOn);
}

function quickNeedsSample(template) {
  return template.part || template.guide === '샘플 평가';
}

// A visit can also own tasks created on its underlying pipeline deal.
function matchesQuickTarget(kind,row,task,visitId) {
  if (visitId) return kind==='visit' && visitId===row.id;
  if (kind==='visit') return task.targetKind==='deal' && row.dealId===task.targetId;
  return task.targetKind===kind && task.targetId===row.id;
}

const quoteReplyActions = {
  '견적 수락':'고객 수락 기록',
  '단가·조건 변경 요청':'변경 견적 작성',
  '수량·품목 변경 요청':'변경 견적 작성',
  '내부 검토 중':'검토 결과 확인',
  '구매 보류':'구매 재개 확인',
  '구매 거절':'재협의',
  '부재중·연락 불가':'재연락'
};
const missedReply='부재중·연락 불가';

const orderVarianceTypes=['부분 발주','고객 요청에 따른 수량 변경','잔여 수량 추후 발주'];
function compareFirstOrder(approved,items,total,policy) {
  const differences=approved.items.map(line=>{
    const quantity=items.find(i=>i.sampleId===line.sampleId)?.quantity||0;
    const delta=quantity-line.quantity;
    return {...line,actual:quantity,delta,rate:Math.abs(delta)*100/line.quantity};
  });
  const delta=total-approved.total;
  const rate=approved.total?delta*100/approved.total:0;
  const changed=differences.some(i=>i.delta);
  const belowMinimum=differences.some(i=>i.actual && i.actual<policy.minimum);
  const requiresReview=changed && (belowMinimum || policy.percent>0 &&
    (Math.abs(rate)>=policy.percent || differences.some(i=>i.rate>=policy.percent)));
  return {differences,delta,rate,changed,requiresReview};
}
