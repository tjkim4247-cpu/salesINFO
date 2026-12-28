-- Also run after restoring a pre-v35 backup. Preserve task IDs, including
-- completed appointments, so reopening the workspace cannot recreate them.
UPDATE followups AS f SET visitId=(
  SELECT q.targetId FROM quick_entries q JOIN field_visits v ON v.id=q.targetId
  WHERE q.targetKind='visit' AND q.followupId=f.id ORDER BY q.rowid DESC LIMIT 1
) WHERE f.visitId IS NULL AND f.id IN (SELECT followupId FROM quick_entries WHERE targetKind='visit');
--> statement-breakpoint
UPDATE followups AS f SET visitId=(SELECT id FROM field_visits WHERE leadId=f.targetId)
WHERE f.visitId IS NULL AND f.targetKind='lead' AND f.originKey IS NULL AND f.targetId IN (SELECT leadId FROM field_visits);
--> statement-breakpoint
UPDATE followups AS f SET visitId=v.id FROM field_visits v
WHERE f.visitId IS NULL AND f.targetKind='deal' AND f.targetId=v.dealId
  AND f.due=v.due AND f.title=v.nextAction;
--> statement-breakpoint
-- An exact appointment on this visit takes precedence over creating a copy.
-- Never associate by customer/contact name or account alone.
UPDATE followups SET visitPlan=1 WHERE id IN (
  SELECT (SELECT f.id FROM followups f WHERE f.visitId=v.id AND f.due=v.due
    AND lower(replace(f.title,' ',''))=lower(replace(v.nextAction,' ',''))
    AND NOT EXISTS (SELECT 1 FROM quick_entries q WHERE q.followupId=f.id AND q.independent=1)
    ORDER BY (f.status='대기') DESC,
      EXISTS (SELECT 1 FROM quick_entries q WHERE q.followupId=f.id AND q.targetKind='visit') DESC,
      f.createdAt DESC, f.rowid DESC LIMIT 1)
  FROM field_visits v WHERE NOT EXISTS (SELECT 1 FROM followups p WHERE p.visitId=v.id AND p.visitPlan=1)
);
--> statement-breakpoint
UPDATE field_visits SET nextAction=f.title FROM followups f
WHERE f.visitId=field_visits.id AND f.visitPlan=1 AND f.due=field_visits.due
  AND f.title<>field_visits.nextAction AND lower(replace(f.title,' ',''))=lower(replace(field_visits.nextAction,' ',''));
--> statement-breakpoint
-- Generated delivery, evaluation and order reminders already have their own
-- workflow. Only promote an actual dated appointment, never each contact log.
INSERT INTO followups(id,targetKind,targetId,accountId,owner,title,due,note,status,createdAt,visitId,visitPlan)
SELECT 'W-'||hex(randomblob(16)),CASE WHEN v.leadId IS NULL THEN 'account' ELSE 'lead' END,
  coalesce(v.leadId,v.accountId),v.accountId,v.owner,v.nextAction,v.due,'','대기',v.visitedOn||'T00:00:00',v.id,1
FROM field_visits v
WHERE v.disposition IN ('진행','보류') AND v.due<>'' AND trim(v.nextAction)<>''
  AND NOT EXISTS (SELECT 1 FROM followups f WHERE f.visitId=v.id AND (f.visitPlan=1 OR
    (f.status='대기' AND f.owner=v.owner AND f.due=v.due AND f.title=v.nextAction)))
  AND (
    EXISTS (SELECT 1 FROM pack_contacts c WHERE c.visitId=v.id AND c.nextAction=v.nextAction AND c.due=v.due AND c.orderId IS NULL)
    OR ((v.quoteId IS NULL OR v.samplePlanJson<>'') AND NOT EXISTS (SELECT 1 FROM eco_sample_requests e WHERE e.visitId=v.id)
      AND v.nextAction NOT IN ('요청 샘플 발송 확인','샘플 발송 확인','샘플 방문 전달 확인','제공 불가 사유 안내'))
  );
--> statement-breakpoint
UPDATE leads SET followUp=v.due,version=leads.version+1 FROM field_visits v
WHERE v.leadId=leads.id AND v.disposition<>'종료' AND leads.followUp IS NOT v.due
  AND EXISTS (SELECT 1 FROM followups f WHERE f.visitId=v.id AND f.visitPlan=1 AND f.due=v.due AND f.title=v.nextAction);
