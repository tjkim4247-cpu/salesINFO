INSERT INTO leads(id,company,name,email,source,owner,status,note,date,followUp,topic,application,modelInterest,monthlyQty)
VALUES ('L-FD000000000000000000000000000001','[시연] 한끼푸드','구매 담당','buyer@hankki.example','전시회','local-owner','신규','국물 포장 시 누수가 적은 용기 상담',strftime('%Y-%m-%dT%H:%M:%S','now','+9 hours'),date('now','+9 hours'),'용기 샘플','국물 포장','몸체와 밀폐 뚜껑',8000)
ON CONFLICT(id) DO NOTHING;
INSERT INTO accounts(id,name,nameKey,industry,contact,email,owner,createdAt)
VALUES ('A-FD000000000000000000000000000002','[시연] 온찬도시락','[시연] 온찬도시락','도시락 제조','포장 담당','buyer@onchan.example','local-owner',strftime('%Y-%m-%dT%H:%M:%S','now','+9 hours'))
ON CONFLICT DO NOTHING;
INSERT INTO field_visits(id,accountId,owner,contact,purpose,needs,nextAction,due,visitedOn,channel,modelInterest,monthlyQty)
SELECT 'V-FD000000000000000000000000000002',id,'local-owner','포장 담당','[시연] 도시락 몸체·뚜껑 비교','배송 중 결합력과 적재 높이 확인','포장 테스트 결과 확인',date('now','+9 hours'),date('now','+9 hours','-2 days'),'현장 방문',(SELECT name FROM catalog_items WHERE code='DEMO-BOWL-B'),12000
FROM accounts WHERE id='A-FD000000000000000000000000000002'
ON CONFLICT(id) DO NOTHING;
INSERT INTO field_samples(id,visitId,itemId,specJson,bundle,quantity,delivery,address,plannedOn,deliveredOn,reviewOn,status,feedback)
SELECT 'S-FD'||substr(p.itemId,6),v.id,p.itemId,json_object('itemId',p.itemId,'modelItemId',m.id,'model',m.name,'modelCode',m.code,'part',p.part,'fitGroup',p.fitGroup,'material',p.material,'dimensions',p.dimensions,'color',p.color,'boxQty',p.boxQty,'code',i.code,'name',i.name,'unit','개','unitPrice',i.unitPrice),
'도시락 180',1,'현장 전달','',v.visitedOn,v.visitedOn,v.due,'평가 대기',''
FROM pack_parts p JOIN catalog_items i ON i.id=p.itemId JOIN catalog_items m ON m.id=p.modelItemId JOIN field_visits v ON v.id='V-FD000000000000000000000000000002'
WHERE p.itemId IN ('CI-FE000000000000000000000000000001','CI-FE000000000000000000000000000002')
ON CONFLICT(id) DO NOTHING;
