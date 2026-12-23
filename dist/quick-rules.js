'use strict';

// The editor and the API use the same stage and sample eligibility rules.
const quickStages = ['전체 상담', '신규 리드', '방문 상담', '샘플 평가 대기', '견적 협의', '발주·납품'];
const quickChannels = ['전화·방문', '전화 상담', '현장 방문'];
const quickGuides = ['없음', '용기 상담 시작', '샘플 전달', '샘플 평가', '견적 확인', '발주 확인'];
const quickDays = ['', '0', '1', '3', '7'];

function quickStage(kind, row, ordered, samples) {
  if (kind === 'lead') return '신규 리드';
  if (ordered) return '발주·납품';
  if (row.quoteId) return '견적 협의';
  if (samples.some(s => s.deliveredOn && ['평가 대기', '보류', '변경 요청'].includes(s.status))) return '샘플 평가 대기';
  return '방문 상담';
}

function quickEligible(template, stage, channel) {
  return template.active && (template.stage === '전체 상담' || template.stage === stage)
    && (template.channel === '전화·방문' || template.channel === channel);
}

function quickSampleMatches(template, sample) {
  if (template.part && sample.spec.part !== template.part) return false;
  return template.guide !== '샘플 평가' || Boolean(sample.deliveredOn);
}

function quickNeedsSample(template) {
  return template.part || template.guide === '샘플 평가';
}
