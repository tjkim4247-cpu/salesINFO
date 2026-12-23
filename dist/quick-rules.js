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
