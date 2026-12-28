const companies = [
  ['온새미도시락', '도시락 제조'], ['해온키친', '간편식 제조'], ['아람베이크', '베이커리'], ['노을찬', '반찬 제조'],
  ['푸른들팩토리', '식품 가공'], ['하루한상', '단체 급식'], ['가온델리', '샌드위치 제조'], ['담아찬', '반찬 유통'],
  ['한결급식', '단체 급식'], ['달보드레공방', '디저트 제조'], ['솔담푸드', '식품 가공'], ['시온찬방', '반찬 제조'],
  ['누리런치', '도시락 제조'], ['이든베이크', '베이커리'], ['별담마켓', '식품 유통'], ['마루식탁', '간편식 제조'],
  ['샘온푸드', '식품 가공'], ['들꽃키친', '케이터링'], ['다래밀', '베이커리'], ['오름푸드', '식품 유통'],
];
const staff = ['한가온', '서라온', '윤해솔', '임도담', '정나율', '강이든', '송유담', '문솔하', '배하람'];
const projects = [
  { title: '봄 도시락 신규 용기', stage: '발굴', next: '월 사용량과 기존 용기 규격 확인' },
  { title: '간편식 밀폐 포장', stage: '발굴', next: '냉장 유통 조건과 목표 단가 확인' },
  { title: '샌드위치 케이스 상담', stage: '상담', next: '높이별 샘플과 전달 일정 협의' },
  { title: '반찬 소포장 상담', stage: '상담', next: '샘플 견본과 고객 평가일 확인' },
  { title: '소스 포함 도시락 견적', stage: '제안', quote: '초안', boxes: 2, next: '품목·수량 검토 후 견적 승인 요청' },
  { title: '정기 급식 용기 공급', stage: '제안', quote: '승인 대기', boxes: 4, next: '견적 담당자가 조건 검토 후 승인' },
  { title: '샌드위치 높임 뚜껑 변경', stage: '제안', quote: '반려', boxes: 3, tall: true, next: '수정 단가와 납기 확인 후 재요청' },
  { title: '반찬 배달 트레이 승인 견적', stage: '협상', quote: '승인', boxes: 6, accepted: true, next: '발주서 확인 후 초도 발주 등록' },
  { title: '급식 도시락 초도 납품', stage: '수주', quote: '승인', boxes: 5, ordered: true, next: '첫 납품 일정과 도착 수량 확인' },
  { title: '디저트 트레이 납품 완료', stage: '수주', quote: '승인', boxes: 8, tall: true, ordered: true, delivered: true, next: '사용 결과와 다음 발주 일정 확인' },
];

const id = (prefix, serial) => prefix + '-C0' + serial.toString(16).toUpperCase().padStart(30, '0');
const ownerEmail = 'demo-admin@salesinfo.example';

export function seedProposal(db) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date());
  const day = offset => new Date(Date.parse(today) + offset * 86_400_000).toISOString().slice(0, 10);
  const stamp = (offset, hour = '10:00:00') => day(offset) + 'T' + hour;
  const put = (table, row) => {
    const names = Object.keys(row);
    db.run(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, Object.values(row));
  };

  const members = [{ id: 'local-owner', name: '시연 운영 관리자', role: 'admin', verifiedEmail: ownerEmail }];
  for (const [index, name] of staff.entries()) {
    members.push({ id: 'proposal-staff-' + (index + 1), name: '[샘플] ' + name, role: 'member',
      verifiedEmail: 'staff-' + (index + 1) + '@salesinfo.example' });
  }
  for (const [index, member] of members.entries()) {
    put('members', { ...member, active: 1 });
    if (index) put('staff_access', { email: member.verifiedEmail, role: index <= 2 ? 'manager' : 'member',
      memberId: member.id, createdAt: stamp(-40), updatedAt: stamp(-40) });
  }
  put('inquiry_routes', { topic: '기본', owner: members[1].id });
  put('inquiry_routes', { topic: '용기 샘플', owner: members[2].id });
  put('inquiry_routes', { topic: '기성품 견적', owner: members[3].id });

  const positions = ['주임', '대리', '과장', '팀장'].map((name, index) => {
    const row = { id: id('CP', index + 1), name };
    put('contact_positions', row);
    return row;
  });
  put('contact_duties', { id: id('CD', 1), name: '구매' });
  put('catalog_categories', { id: id('CG', 1), name: '용기' });
  put('catalog_units', { id: id('CU', 1), name: '개' });
  db.run('UPDATE catalog_items SET categoryId = ?, unitId = ? WHERE category = ? AND unit = ?',
    [id('CG', 1), id('CU', 1), '용기', '개']);
  const extraProducts = [
    ['PET-TRAY', '투명 포장 트레이', '용기', '박스', 36_000],
    ['SEAL-FILM', '실링 필름', '필름·봉투', '롤', 28_000],
    ['VAC-BAG', '진공 포장봉투', '필름·봉투', '팩', 12_000],
    ['FOOD-LABEL', '식품 식별 라벨', '라벨', '장', 65],
  ];
  const categories = new Map([['용기', id('CG', 1)]]);
  for (const [index, [suffix, name, category, unit, unitPrice]] of extraProducts.entries()) {
    if (!categories.has(category)) {
      const categoryId = id('CG', categories.size + 1);
      put('catalog_categories', { id: categoryId, name: category });
      categories.set(category, categoryId);
    }
    const unitId = id('CU', index + 2);
    const code = 'DEMO-' + suffix;
    put('catalog_units', { id: unitId, name: unit });
    put('catalog_items', { id: id('CI', index + 1), code, codeKey: code.toLowerCase(), name, category, unit, unitPrice,
      categoryId: categories.get(category), unitId, description: '시연용 기준 단가', createdAt: stamp(-40), updatedAt: stamp(-40) });
  }

  const accounts = companies.map(([company, industry], index) => {
    const name = '[샘플] ' + company;
    const position = positions[index % positions.length];
    const entry = {
      id: id('A', index + 1), name, nameKey: name, industry, contact: `구매 담당 ${index + 1}`,
      contactPosition: position.name, contactPositionId: position.id,
      email: `buyer-${index + 1}@customer.example`, owner: members[(index + 1) % members.length].id, createdAt: stamp(-42),
    };
    put('accounts', entry);
    return entry;
  });

  const parts = db.exec(`SELECT i.id, i.code, i.name, i.unit, i.unitPrice, p.modelItemId, m.name AS model, m.code AS modelCode,
    p.part, p.fitGroup, p.material, p.dimensions, p.color, p.boxQty FROM catalog_items i
    JOIN pack_parts p ON p.itemId=i.id JOIN catalog_items m ON m.id=p.modelItemId ORDER BY i.code`)[0];
  const catalog = parts.values.map(row => Object.fromEntries(parts.columns.map((column, index) => [column, row[index]])));
  for (const [index, project] of projects.entries()) {
    const n = index + 1;
    const customer = accounts[index];
    const { owner } = customer;
    const title = project.title;
    const leadId = id('L', n);
    const dealId = id('D', n);
    const quoteId = id('Q', n);
    const visitId = id('V', n);
    const createdAt = stamp(-18 + index);
    const items = [catalog[0], catalog[project.tall ? 2 : 1]].map(({ id: itemId, ...part }, position) => ({
      ...part, itemId, catalogId: itemId, bundle: part.model, sampleId: id('S', n * 10 + position),
      quantity: (project.boxes || 2) * part.boxQty,
    }));
    const net = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const tax = Math.round(net * .1);
    const total = net + tax;
    const due = day(project.accepted ? 0 : project.ordered ? 3 + index : index + 1);
    put('deals', { id: dealId, accountId: customer.id, name: title, owner, stage: project.stage,
      amount: Math.round(total / 10000), close: project.ordered ? day(-4) : due, next: project.next,
      outcome: project.ordered ? `합성 주문 PO-DEMO-${n}` : '', closedAt: project.ordered ? stamp(-4) : null, createdAt });
    put('leads', { id: leadId, company: customer.name, name: customer.contact, email: customer.email,
      owner, source: index % 2 ? '전화' : '웹 문의', status: '전환 완료', note: title + ' 검토 문의', date: stamp(-22 + index),
      followUp: '', accountId: customer.id, dealId, application: title, topic: '용기 샘플' });
    if (!project.accepted && (!project.quote || project.quote === '초안')) put('followups', { id: id('W', n), targetKind: 'deal', targetId: dealId, accountId: customer.id,
      title: project.next, due, owner, status: '대기', note: '', createdAt });
    if (!project.quote) continue;

    put('quotes', { id: quoteId, dealId, owner, customerName: customer.name, customerContact: customer.contact,
      recipientDuty: '구매', recipientPosition: customer.contactPosition, recipientEmail: customer.email,
      title: title.endsWith('견적') ? title : title + ' 견적', validUntil: project.accepted ? day(-1) : day(30), acceptedOn: project.accepted ? day(-2) : '', itemsJson: JSON.stringify(items), taxRate: 10, net, tax, total,
      note: '품목별 수량, 단가와 공급 조건을 검토하는 시연 견적입니다.', status: project.quote, createdAt });
    if (project.quote === '초안') put('quote_events', {id:id('QE',n*10+4),quoteId,action:'요청 업무 연결',note:id('W',n),actor:owner,date:createdAt});
    for (const [step, event] of ['초안 생성', ...(project.quote === '초안' ? [] : ['승인 요청']),
      ...(['승인', '반려'].includes(project.quote) ? [project.quote] : [])].entries()) {
      put('quote_events', { id: id('QE', n * 10 + step), quoteId, action: event, note: '합성 시연 이력',
        actor: step === 2 ? members[1].id : owner, date: stamp(-8, `1${step}:00:00`) });
    }
    if (project.accepted) put('quote_events', { id:id('QE',n*10+3),quoteId,action:'고객 수락',
      note:day(-2),actor:owner,date:stamp(-2) });
    put('field_visits', { id: visitId, accountId: customer.id, owner, contact: customer.contact, purpose: title,
      needs: '포장 적합성, 박스 입수와 단가 검토', nextAction: project.next, due, visitedOn: day(-12),
      modelInterest: items[0].model, monthlyQty: items[0].quantity * 2, channel: '현장 방문', leadId, dealId, quoteId,
      reorderDue: project.delivered ? due : '' });
    for (const item of items) {
      put('field_samples', { id: item.sampleId, visitId, itemId: item.itemId, specJson: JSON.stringify(item),
        bundle: item.bundle, quantity: 3, delivery: '현장 전달', address: '', plannedOn: day(-11), deliveredOn: day(-11),
        reviewOn: day(-9), status: '채택', feedback: '몸체와 뚜껑 결합 확인' });
    }
    if (!project.ordered) continue;

    const orderId = id('PO', n);
    put('field_orders', { id: orderId, visitId, quoteId, owner, orderedOn: day(-4),
      deliveryOn: day(project.delivered ? -2 : 4), reference: `PO-DEMO-${n}`, itemsJson: JSON.stringify(items), net, tax, total });
    if (project.delivered) {
      put('pack_contacts', { id: id('PC', n), visitId, actor: owner, occurredOn: day(-2), channel: '납품',
        note: '요청한 수량이 도착했습니다.', nextAction: project.next, due, orderId, createdAt: stamp(-2) });
    }
  }
}
