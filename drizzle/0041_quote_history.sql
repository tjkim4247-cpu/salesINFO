-- Existing visit revisions already identify the source in the draft event.
UPDATE quotes SET previousId=COALESCE((
  SELECT p.id FROM quote_events e JOIN quotes p ON e.note='이전 승인 견적 '||p.id
  WHERE e.action='초안 생성' AND e.quoteId=quotes.id AND p.dealId=quotes.dealId AND p.id<>quotes.id
),'') WHERE previousId='';
--> statement-breakpoint
WITH RECURSIVE chain(id,root,depth) AS (
  SELECT id,id,1 FROM quotes WHERE previousId=''
  UNION ALL
  SELECT q.id,c.root,c.depth+1 FROM quotes q JOIN chain c ON q.previousId=c.id
)
UPDATE quotes SET rootId=c.root, revision=c.depth FROM chain c WHERE quotes.id=c.id;
