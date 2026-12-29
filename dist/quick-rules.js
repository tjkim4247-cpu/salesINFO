'use strict';

// The editor and the API use the same stage and sample eligibility rules.
const quickStages = ['전체 상담', '신규 리드', '방문 상담', '샘플 평가 대기', '견적 협의', '발주·납품',
  '발굴','상담','제안','협상','수주','실주'];
const quickChannels = ['전화·방문', '전화 상담', '현장 방문', '이메일', '미팅'];
const quickChannelsForEntry = ['전화 상담','현장 방문','이메일','미팅','메모'];
const quickGuides = ['없음', '용기 상담 시작', '샘플 전달', '샘플 평가', '견적 확인', '발주 확인'];
const quickDays = ['', '0', '1', '3', '7'];

// Keep the stored deal stage for API requests, template matching and historical records.
function stageLabel(value) {
  return value === '실주' ? '거래 무산' : value;
}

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

// Only a primary appointment can stand in for a sample reminder. A task with a
// similar name, a different due date or a different visit must remain independent.
function sampleMilestone(sample) {
  if (sample.status==='전달 대기') return sample.delivery==='택배' ? 'ship' : 'deliver';
  if (sample.status==='배송 중') return 'receive';
  if (sample.status==='평가 대기' || sample.status==='보류') return 'review';
  return '';
}

function sampleMilestoneDue(sample) {
  return sample.status==='전달 대기' ? sample.plannedOn : sample.reviewOn;
}

const sampleReminderTitles={ship:'샘플 발송 확인',deliver:'샘플 방문 전달 확인',receive:'샘플 수령 확인',review:'고객 평가 확인'};

function generatedSamplePlan(visit) {
  return ['웹 신청','샘플실 전화 예약'].includes(visit.channel) &&
    ['요청 샘플 발송 확인','샘플 발송 확인','샘플 방문 전달 확인','샘플 출고','샘플실 방문 전달',
      '원문 출고 안내 및 수령 확인','샘플 수령·고객 평가 확인'].includes(visit.nextAction);
}

// No active customer appointment. Pick the earliest remaining sample date,
// using the same default for the display and the server's change check.
function remainingVisitPlan(visit,samples,completed) {
  const fallback=completed ? {title:'',due:''} : {title:visit.nextAction,due:visit.due};
  if (visit.disposition!=='진행' || visit.quoteId || !samples.length || (!completed && !generatedSamplePlan(visit))) return fallback;
  const next=samples.filter(s=>sampleMilestone(s) && sampleMilestoneDue(s))
    .sort((a,b)=>sampleMilestoneDue(a).localeCompare(sampleMilestoneDue(b)) || a.id.localeCompare(b.id))[0];
  return next ? {title:sampleReminderTitles[sampleMilestone(next)],due:sampleMilestoneDue(next)} : {title:'',due:''};
}

function sampleAppointmentTargets(visit,task,samples,sampleId) {
  if (!task?.visitPlan || task.visitId!==visit.id || task.status!=='대기' ||
      task.owner!==visit.owner || visit.disposition!=='진행') return [];
  if (task.processRef) return linkedSampleRows(task.processRef,samples);
  const title=task.title.replace(/[\s·()]/g,'');
  const matches={
    ship:/^(?:요청)?샘플(?:택배)?(?:발송|출고)(?:대기|확인|예정|택배로발송)?$/,
    deliver:/^샘플(?:실)?방문전달(?:확인|예정)?$/,
    receive:/^(?:고객)?샘플수령(?:여부)?확인$/,
    review:/^(?:(?:샘플)?고객평가|샘플평가|고객샘플평가|포장테스트|샘플테스트)(?:결과|의견|회신)?(?:확인|요청후확인|및채택여부기록)?$/
  };
  const delivery=/^(?:요청)?샘플(?:준비및)?전달(?:확인|예정)?$/.test(title);
  return samples.filter(s=>{
    if (s.visitId!==visit.id || (sampleId && sampleId!==s.id) || sampleMilestoneDue(s)!==task.due) return false;
    const phase=sampleMilestone(s);
    if (phase==='review' && sampleId && /^(?:평가|테스트)?결과회신(?:확인)?$/.test(title)) return true;
    return matches[phase]?.test(title) || (delivery && (phase==='deliver' || phase==='ship'));
  });
}


// processRef stores a step followed by the exact IDs it covers. Labels are used
// only for initial matching of a customer appointment, never for separate work.
function appointmentRef(visit,task,samples,sampleId) {
  if (!task?.visitPlan || task.visitId!==visit.id) return '';
  if (task.processRef) return task.processRef;
  const targets=sampleAppointmentTargets(visit,task,samples,sampleId);
  if (targets.length) return [sampleMilestone(targets[0]),...targets.map(s=>s.id)].join('|');
  const title=task.title.replace(/[\s·()]/g,'');
  if (/^(?:채택조합(?:으로)?|변경)?견적(?:서)?(?:작성(?:및승인요청)?|승인요청|수정및재승인요청|재승인요청)$/.test(title)) return 'quote|'+visit.id;
  if (/^재주문(?:수량과납기협의|등록|접수)$/.test(title)) return 'repeat|'+visit.id;
  return '';
}

function processPhase(ref) {
  return ref?.split('|')[0] || '';
}

function linkedSampleRows(ref,samples) {
  const [phase,...ids]=ref.split('|');
  return samples.filter(s=>ids.includes(s.id) && sampleMilestone(s)===phase);
}

function leadFirstContact(task,leadId) {
  return task.targetKind==='lead' && task.targetId===leadId &&
    (task.originKey==='intake:'+leadId || task.originKey==='manual:'+task.id);
}

function firstContactTitle(title) {
  return /^(?:웹문의|고객에게|고객|리드)?첫(?:연락|통화)(?:확인)?$/.test(title.replace(/\s/g,''));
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
