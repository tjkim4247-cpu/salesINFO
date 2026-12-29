'use strict';

const reportTabs = ['경영 종합 현황','영업 전환 분석','고객사 분석','제품·샘플 분석','담당자별 분석','납품·품질 분석'];
let reportTab = 0;
let reportDetails;
const reportBasis = {sales:'amount', quotes:'amount'};

// Both totals and drill-downs consume the same records. Currency here is always KRW.
function reportRecords(month, owner) {
  const today = day();
  const prev = shiftCalendarDate(month + '-01', -1).slice(0,7);
  const selected = row => !owner || row.owner === owner;
  const index = rows => new Map(rows.map(row => [row.id, row]));
  const accounts = index(data.accounts);
  const deals = index(data.deals);
  const visits = index(data.fieldVisits);
  const byLead = new Map(data.fieldVisits.filter(v=>v.leadId).map(v=>[v.leadId,v]));
  const first = new Map(data.fieldOrders.map(o=>[o.visitId,o]));
  const received = new Map(data.packContacts.filter(c=>c.orderId).map(c=>[c.orderId,c]));
  const quoteSent = new Map(successfulDeliveries().reverse().map(d=>[d.quoteId,d]));
  const entry = (kind, row, when, subject, state, note='', amount=0, accountId=row.accountId, person=row.owner) =>
    ({kind, id:row.id, row, when:when || '', subject, state, note, amount, accountId, owner:person});
  const monthly = (rows, period=month) => rows.filter(r=>selected(r) && r.when.startsWith(period));
  const dealRows = data.deals.map(d=>entry('deal',d,d.closedAt,d.name,stageLabel(d.stage),d.outcome,Math.round(d.amount*10000)));
  const closed = monthly(dealRows).filter(r=>['수주','실주'].includes(r.row.stage));
  const won = closed.filter(r=>r.row.stage==='수주');
  const wonHistory = dealRows.filter(r=>selected(r) && r.row.stage==='수주' && r.when);
  const oldWon = monthly(wonHistory,prev);
  const leads = data.leads.map(l=>{
    const client=l.accountId || byLead.get(l.id)?.accountId || deals.get(l.dealId)?.accountId;
    return entry('lead',l,l.date,l.application || l.topic || l.name,l.status,l.source,0,client);
  });
  const consultations = data.fieldVisits.map(v=>entry('visit',v,v.visitedOn,v.purpose,packStage(v),v.needs));
  const allOrders = packAllPurchases().map(o=>{
    const v=visits.get(o.visitId);
    const person=deals.get(o.dealId || v?.dealId)?.owner || o.owner;
    return entry('order',o,o.orderedOn,o.reference,received.has(o.id)?'납품 완료':'납품 대기',
      [o.quoteId?'초도 발주':'재주문',v?.purpose,o.varianceType,o.varianceNote].filter(Boolean).join(' · '),o.total,v?.accountId,person);
  });
  const visitsMonth = monthly(consultations);
  const orders = monthly(allOrders);
  const priorOrders = monthly(allOrders,prev);
  const enrolled = new Set(data.fieldSamples.filter(s=>s.status==='채택').map(s=>s.visitId));
  const adopted = visitsMonth.filter(r=>enrolled.has(r.id));
  const converted = visitsMonth.filter(r=>first.has(r.id));
  const superseded = new Set(data.quotes.map(q=>q.previousId).filter(Boolean));
  const quoteRows = data.quotes.filter(q=>!superseded.has(q.id)).map(q=>{
    const d=deals.get(q.dealId);
    return entry('quote',q,q.createdAt,q.title+' · V'+(q.revision || 1),
      q.acceptedOn?'고객 수락':q.status,q.changeReason || '',q.total,d?.accountId,d?.owner || q.owner);
  });
  const pipeline = quoteRows.filter(r=>selected(r) && (liveQuote(r.row) || acceptedWork(r.row)));
  const stamp=now();
  const tickets = data.tickets.map(t=>{
    const measured=Boolean(t.firstResponseAt || t.due<=stamp);
    const onTime=Boolean(t.firstResponseAt && t.firstResponseAt.slice(0,16)<=(t.firstResponseDue || t.due));
    return {...entry('ticket',t,t.createdAt,t.title,t.status,[t.fieldItemCode,t.issueKind,t.resolution].filter(Boolean).join(' · ')),measured,onTime,
      verdict:measured?(onTime?'응대 준수':'응대 지연'):'판정 전'};
  });
  const samples = data.fieldSamples.map(s=>{
    const v=visits.get(s.visitId);
    return {...entry('visit',v,s.deliveredOn,s.spec.name,s.status,[s.bundle,s.feedback].filter(Boolean).join(' · ')),sample:s};
  });
  const leadIndex = index(leads);
  const visitIndex = index(consultations);
  const sources = new Map([...leads,...consultations,...dealRows,...allOrders,...quoteRows,...tickets].map(e=>[e.id,e]));
  const linked = (kind,row,when,subject,state,note,source) => ({
    ...entry(kind,row,when,subject,state,note,0,row.accountId || source?.accountId),
    leadId:source?.kind==='lead'?source.id:undefined
  });
  const tasks = data.followups.filter(t=>t.targetKind!=='meeting').map(t=>
    linked('followup',t,t.due,t.title,t.status,t.note,sources.get(t.visitId || t.targetId)));
  const missed = new Set(data.quickEntries.filter(e=>e.templateName==='부재중').map(e=>e.id));
  const activity = data.activities.filter(a=>contactTypes.has(a.type)).map(a=>{
    const target=sources.get(a.visitId || a.recordId);
    const failed=missed.has(a.id)||a.replyResult===missedReply;
    return {...linked('activity',a,activityWhen(a),a.type,failed?'부재중':'영업 활동',a.text,target),target,failed};
  });
  const customerKey = r => r.accountId || r.leadId || r.id;
  const company = r => accounts.get(r.accountId)?.name || leadIndex.get(r.leadId || r.id)?.row.company || '미연결 기록';
  return {month,prev,today,owner,selected,monthly,accounts,deals,visits,byLead,first,received,quoteSent,
    closed,won,wonHistory,oldWon,leads,consultations,visitsMonth,orders,priorOrders,allOrders,adopted,converted,quoteRows,pipeline,
    tickets,samples,entry,leadIndex,visitIndex,sources,tasks,activity,customerKey,company};
}

function reportSum(rows) { return rows.reduce((sum,r)=>sum+r.amount,0); }
function reportDays(from,to) { return (Date.parse(to.slice(0,10))-Date.parse(from.slice(0,10)))/86400000; }
function reportRatio(n,d) { return d?`${(n*100/d).toFixed(1)}%`:'—'; }
function reportMean(rows,unit='일') {
  return rows.length ? (rows.reduce((sum,r)=>sum+r.duration,0)/rows.length).toFixed(1)+unit : '—';
}

// A won deal already includes its order value. Classify by the linked deal, never add the order again.
function reportSalesMonths(ctx) {
  const kinds=new Map();
  for(const {row} of ctx.allOrders) {
    const id=row.dealId || ctx.visits.get(row.visitId)?.dealId;
    if(id)kinds.set(id,row.quoteId?0:1);
  }
  const labels=['초도 발주','재주문','일반 거래'];
  const months=[];
  let key=ctx.month;
  for(let i=0;i<6;i++) {
    const rows=ctx.monthly(ctx.wonHistory,key).map(r=>({...r,verdict:labels[kinds.get(r.id)??2]}));
    const parts=labels.map((label,index)=>({label,rows:rows.filter(r=>r.verdict===label),color:['#386ac5','#13887e','#8862bc'][index]}));
    months.unshift({key,rows,parts,total:reportSum(rows)});
    key=shiftCalendarDate(key+'-01',-1).slice(0,7);
  }
  return months;
}

function reportQuoteParts(ctx) {
  const groups=[
    {label:'초안·승인 대기·반려',color:'#657b9c',rows:[]},
    {label:'승인 후 전달 대기',color:'#cb7b1f',rows:[]},
    {label:'고객 전달 후 협의',color:'#386ac5',rows:[]},
    {label:'고객 수락 후 수주 대기',color:'#13887e',rows:[]}
  ];
  for(const r of ctx.pipeline) {
    const stage=r.row.acceptedOn?3:r.row.status!=='승인'?0:ctx.quoteSent.has(r.id)?2:1;
    groups[stage].rows.push(r);
  }
  return groups;
}

// Match the elapsed days for an open month. Completed months use their full totals.
function reportComparableOrders(ctx,rows) {
  if(!ctx.today.startsWith(ctx.month) || !shiftCalendarDate(ctx.today,1).startsWith(ctx.month))return rows;
  return rows.filter(r=>r.when.slice(8,10)<=ctx.today.slice(8,10));
}

function reportRing(parts,total) {
  let offset=0;
  const point=share=>[100+83*Math.sin(share*2*Math.PI),100-83*Math.cos(share*2*Math.PI)].join(' ');
  const slices=parts.map(({value,label,color},i)=>{
    if(!value)return '';
    const start=point(offset/total);
    offset+=value;
    const end=point(offset/total);
    return `<path data-report-slice="${i}" d="M ${start} A 83 83 0 ${value>total/2?1:0} 1 ${end}" stroke="${color}">
      <title>${label} · ${reportRatio(value,total)}</title></path>`;
  }).join('');
  return `<svg viewBox="0 0 200 200" aria-hidden="true" fill="none" stroke-width="29">${slices}</svg>`;
}

function reportsPage() {
  const month=reportMonth || day().slice(0,7);
  const ctx=reportRecords(month,reportOwner);
  const {prev,today,selected,monthly,closed,won,oldWon,visitsMonth,orders,priorOrders,adopted,converted,pipeline,first,byLead,quoteSent,received,company,customerKey}=ctx;
  const leads=monthly(ctx.leads);
  const tickets=monthly(ctx.tickets);
  const judged=tickets.filter(r=>r.measured);
  const initial=orders.filter(r=>r.row.quoteId);
  const repeats=orders.filter(r=>!r.row.quoteId);
  const valid = r=>!!r.row.dealId;
  const success = r=>r.row.stage==='수주';
  const records=[];
  const scope=reportOwner?ownerName(reportOwner):'전체 담당자';
  const period=packMonthlyLabel(month);
  const current=`현재 · ${today}`;
  const amount=rows=>krw(reportSum(rows));
  const count=rows=>number.format(rows.length)+'건';
  const group=(rows,by)=>[...Map.groupBy(rows,by)];
  const drill=(title,rows,value,basis=period)=>{
    const id=records.push({title,rows,basis,value})-1;
    return `data-report-metric="${id}" aria-haspopup="dialog" aria-label="${escapeHtml([title,value,basis,'상세 보기'].join(' · '))}"`;
  };
  function card(title,rows,value=count(rows),note='',basis=period) {
    return `<button type="button" class="metric" ${drill(title,rows,value,basis)}><span class="metric-label">${escapeHtml(title)}<span aria-hidden="true">↗</span></span>
      <strong class="metric-value">${escapeHtml(value)}</strong><span class="metric-note">${escapeHtml(note || basis)}</span></button>`;
  }
  const cards=(...items)=>`<section class="metrics rpt-cards" aria-label="${reportTabs[reportTab]} 핵심 지표">${items.join('')}</section>`;
  function line(title,rows,value=count(rows),note='',basis=period,portion) {
    const meter=portion===undefined?'':`<meter min="0" max="1" value="${Math.min(1,Math.max(0,portion||0))}" aria-hidden="true"></meter>`;
    return `<button type="button" class="rpt-line" ${drill(title,rows,value,basis)}>
      <span>${escapeHtml(title)}${note?`<small>${escapeHtml(note)}</small>`:''}${meter}</span><b>${escapeHtml(value)}</b><span aria-hidden="true">›</span></button>`;
  }
  const cell=(title,rows,value=count(rows),basis=period)=>`<button type="button" class="row-link rpt-cell" ${drill(title,rows,value,basis)}>${escapeHtml(value)}</button>`;
  function barCell(title,rows,value,ratio) {
    const width=Math.min(100,Math.max(0,ratio*100||0));
    return `<button type="button" class="row-link rpt-cell rpt-bar-cell" ${drill(title,rows,value)}>
      ${escapeHtml(value)}<span><span style="width:${width}%"></span></span></button>`;
  }
  function section(title,caption,...items) {
    return `<section class="panel rpt-section">${panelHead(title,caption)}${items.join('') || '<p class="empty">해당하는 기록이 없습니다.</p>'}</section>`;
  }
  const pair=(left,right)=>`<div class="rpt-pair">${left}${right}</div>`;
  function grid(headers,rows) {
    if(!rows.length)return '<p class="empty">해당하는 기록이 없습니다.</p>';
    return `<div class="rpt-grid"><table><thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([label,...cells])=>`<tr><th scope="row">${label}</th>${cells.map((html,i)=>
        `<td data-col="${headers[i+1]}">${html}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  const percent=(rows,pred)=>reportRatio(rows.filter(pred).length,rows.length);
  const rate=(name,rows,pred,note,basis=period)=>{
    const matched=rows.filter(pred);
    return line(name,rows.map(r=>({...r,verdict:pred(r)?'해당':'미해당'})),reportRatio(matched.length,rows.length),
      `${note} · ${matched.length} / ${rows.length}건`,basis,matched.length/rows.length);
  };
  const diff=(a,b)=>{
    if(!b)return a?'비교 기준 없음':'변동 없음';
    return ((a-b)>0?'+':'')+((a-b)*100/b).toFixed(1)+'%';
  };
  function salesTrend(months) {
    const max=Math.max(...months.map(m=>m.total));
    const range=packMonthlyLabel(months[0].key)+' – '+period;
    const label='최근 6개월 수주 추이';
    if(!months.some(m=>m.rows.length))return section(label,range,'<p class="empty">이 기간에 수주한 거래가 없습니다.</p>');
    const unit=max>=100000000?100000000:max>=10000?10000:1;
    const scale=unit===1?'원':unit===10000?'만원':'억원';
    const rounded=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1});
    const legend=months[0].parts.map(({label,color},i)=>{
      const rows=months.flatMap(m=>m.parts[i].rows);
      return `<button type="button" ${drill(label,rows,amount(rows),range)} style="--swatch:${color}">${label}</button>`;
    }).join('');
    const bars=months.map(({key,rows,parts,total})=>{
      const basis=packMonthlyLabel(key);
      const partsWithSales=parts.filter(p=>p.rows.length);
      const detail=partsWithSales.map(p=>`${p.label} ${amount(p.rows)}`).join(' · ');
      const segments=partsWithSales.map(p=>{
        const value=reportSum(p.rows);
        if(!value)return '';
        const style=`height:${100*value/max}%;background:${p.color}`;
        if(partsWithSales.length===1)return `<span style="${style}"></span>`;
        return `<button type="button" style="${style}" ${drill(p.label,p.rows,amount(p.rows),basis)}
          title="${basis} · ${p.label} · ${amount(p.rows)} · ${count(p.rows)}"></button>`;
      }).join('');
      const value=total && total/unit<0.1?'&lt;0.1':rounded.format(total/unit);
      return `<div class="rpt-column">
        <button type="button" class="rpt-month" ${drill('월간 수주액',rows,amount(rows),basis)}
          title="${basis} · ${amount(rows)} · ${count(rows)}${detail?'&#10;'+detail:''}">${Number(key.slice(5))}월</button>
        <div class="rpt-stack">${segments}<b>${value}</b></div></div>`;
    }).join('');
    return `<section class="panel rpt-section rpt-trend">
      ${panelHead(label,`${range} · 단위 ${scale}`,`<div class="rpt-key" aria-label="6개월 유형별 수주 내역">${legend}</div>`)}
      <div class="rpt-columns">${bars}</div></section>`;
  }

  function composition(key,title,basis,groups) {
    const byCount=reportBasis[key]==='count';
    const valueOf=rows=>byCount?rows.length:reportSum(rows);
    const display=byCount?count:amount;
    const rows=groups.flatMap(g=>g.rows);
    const total=valueOf(rows);
    const parts=groups.map(g=>({...g,value:valueOf(g.rows)}));
    const filled=parts.filter(p=>p.value>0);
    const ring=filled.length>1;
    const controls=`<div class="rpt-units" role="group" aria-label="${title} 기준">
      ${['amount','count'].map((unit,i)=>`<button type="button" data-report-unit="${unit}" data-report-chart="${key}"
        aria-pressed="${reportBasis[key]===unit}">${i?'건수':'금액'}</button>`).join('')}</div>`;
    const centerSize=Math.min(10,106/display(rows).length);
    const center=`<button type="button" class="rpt-total" style="--value-size:${centerSize}cqi" ${drill(title,rows,display(rows),basis)}>
      <span>${ring?'전체':rows.length?'합계':'집계 내역 없음'}</span><strong>${display(rows)}</strong>
      <small>${byCount?amount(rows):count(rows)}</small></button>`;
    const legend=parts.map(({label,rows,color,value},i)=>`<button type="button" data-report-key="${i}"
        style="--swatch:${color}" ${drill(label,rows,`${amount(rows)} · ${count(rows)}`,basis)}>
        <span>${label}</span><strong>${ring?reportRatio(value,total):''}</strong>
        <small>${byCount?count(rows)+' · '+amount(rows):amount(rows)+' · '+count(rows)}</small></button>`).join('');
    return `<section class="panel rpt-section rpt-composition" data-composition="${key}">
      ${panelHead(title,basis,controls)}
      <div class="rpt-split"><div class="${ring?'rpt-ring':'rpt-single'}">${ring?reportRing(parts,total):''}${center}</div>
        <div class="rpt-legend">${legend}</div></div></section>`;
  }

  const repeatVisits=new Set(data.packReorders.map(r=>r.visitId));
  const repeatRate=r=>repeatVisits.has(r.row.visitId);
  const reorderCard=()=>card('초도 후 재주문율',initial.map(r=>({...r,verdict:repeatRate(r)?'재주문 있음':'재주문 없음'})),
    percent(initial,repeatRate),`초도 ${count(initial)} 중 재주문 ${count(initial.filter(repeatRate))}`);

  function overviewReport() {
    const months=reportSalesMonths(ctx);
    const quotes=reportQuoteParts(ctx);
    const accepted=quotes[3].rows;
    const delayed=pipeline.filter(r=>r.state==='승인 대기'&&approvalInfo(r.row).late);
    const lost=closed.filter(r=>!success(r));
    const active=ctx.consultations.filter(r=>selected(r)&&r.row.disposition==='진행'&&!first.has(r.id));
    const evaluation=active.filter(r=>packSamplesFor(r.id).some(s=>s.status==='평가 대기'));
    const noOrder=active.filter(r=>packSamplesFor(r.id).some(s=>s.status==='채택'));
    const late=ctx.allOrders.filter(r=>selected(r)&&!received.has(r.id)&&r.row.deliveryOn<today);
    const atRisk=cycleEntries().filter(r=>r.when && r.when<today);
    return cards(
      card('월간 수주액',won,amount(won),`수주 ${count(won)} · ${reportSum(oldWon)?'전월 대비 '+diff(reportSum(won),reportSum(oldWon)):'전월 수주액 0원'}`),
      card('수주율',closed,percent(closed,success),`종료 ${count(closed)} 중 수주 ${count(won)}`),
      card('고객 수락 후 수주 대기',accepted,amount(accepted),`현재 ${count(accepted)} · 발주 또는 계약 확인`,current),
      reorderCard())+
      salesTrend(months)+
      `<div class="rpt-pair rpt-compositions">${composition('sales','수주액 구성',period+' · 거래 종료일 기준',months.at(-1).parts)}
        ${composition('quotes','진행 견적 구성',current+' · 최신 견적 기준',quotes)}</div>`+
      pair(section('후속 확인이 필요한 고객',`${current} · 상담, 견적 또는 고객사별 품목 기준`,
        line('채택 후 미발주',noOrder,count(noOrder),'',current),
        line('승인 요청 후 24시간 경과',delayed,count(delayed),'',current),
        line('재주문 연락일 경과',atRisk,count(atRisk),'',current),
        line('평가 회신 대기',evaluation,count(evaluation),'',current),
        line('납품 확인 기한 경과',late,count(late),'',current)),
      section('고객 응대와 상담 전환',`${period}에 접수한 리드·티켓과 시작한 상담`,
        line('리드 전환율',leads.map(r=>({...r,verdict:valid(r)?'거래 전환':'미전환'})),percent(leads,valid),`접수 ${count(leads)} 중 거래 전환 ${count(leads.filter(valid))}`),
        line('첫 응대 기한 준수율',judged,percent(judged,r=>r.onTime),`티켓 판정 ${count(judged)} · 지연 ${count(judged.filter(r=>!r.onTime))}`),
        line('전체 상담',visitsMonth),line('샘플 채택',adopted),rate('초도 발주 전환',visitsMonth,r=>first.has(r.id),'상담 기준')))+
      section('수주 및 발주 실적',`${period} · 발주는 발주일 기준이며 수주액에 포함`,
        line('전월 수주액',oldWon,amount(oldWon),count(oldWon),packMonthlyLabel(prev)),
        line('초도 발주',initial,amount(initial),count(initial)),line('재주문',repeats,amount(repeats),count(repeats)),
        line('거래 무산',lost,amount(lost),count(lost)));
  }

  function conversionReport() {
    const delivered=new Set(data.fieldSamples.filter(s=>s.deliveredOn).map(s=>s.visitId));
    const chosen=r=>packSamplesFor(r.id).some(s=>s.status==='채택');
    const quoted=visitsMonth.filter(r=>r.row.quoteId);
    const ordered=r=>first.has(r.id);
    function funnel() {
      let rows=visitsMonth;
      return [['용기 상담',()=>true],['샘플 전달',r=>delivered.has(r.id)],['샘플 채택',chosen],
        ['견적 작성',r=>!!r.row.quoteId],['초도 발주',ordered]].map(([label,match])=>{
        rows=rows.filter(match);
        const share=rows.length/(visitsMonth.length||1);
        return `<button type="button" class="rpt-stage" ${drill(label,rows,count(rows),period+' 시작 상담 · 누적 도달')}>
          <span>${label}</span><span class="rpt-stage-track"><span style="width:${100*share}%"></span></span>
          <b>${count(rows)}</b><small>${reportRatio(rows.length,visitsMonth.length)}</small></button>`;
      }).join('');
    }
    const orderLag=converted.map(r=>({...r,duration:reportDays(r.when,first.get(r.id).orderedOn)})).filter(r=>r.duration>=0);
    const fromLead=[], firstTouch=[];
    for(const lead of leads) {
      const v=byLead.get(lead.id);
      const order=first.get(v?.id);
      if(order && order.orderedOn>=lead.when.slice(0,10)) fromLead.push({...lead,duration:reportDays(lead.when,order.orderedOn)});
      const dates=[...ctx.tasks.filter(t=>leadFirstContact(t.row,lead.id)).map(t=>t.row.completedAt),
        ...ctx.activity.filter(a=>!a.failed && (a.row.recordId===lead.id || (v && a.row.visitId===v.id))).map(a=>a.when),
        v && contactTypes.has(v.channel) && v.visitedOn].filter(d=>d && d.slice(0,10)>=lead.when.slice(0,10)).sort();
      if(dates.length) firstTouch.push({...lead,duration:reportDays(lead.when,dates[0])});
    }
    const pending=pipeline.filter(r=>r.state==='승인 대기').map(r=>{
      const start=approvalInfo(r.row).at;
      return {...r,when:start,verdict:reportDays(start,today)+'일 대기'};
    });
    const replied=pipeline.filter(r=>!r.row.acceptedOn && quoteSent.has(r.id)).map(r=>{
      const step=deliveryStep(r.row);
      return {...r,state:step.state,when:step.delivery.updatedAt,note:step.title};
    });
    const revised=pipeline.filter(r=>r.row.previousId);
    const quotes=new Map(data.quotes.map(q=>[q.id,q]));
    const variance=initial.filter(r=>quotes.has(r.row.quoteId)).map(r=>{
      const offer=quotes.get(r.row.quoteId).total;
      return {...r,offer,verdict:`승인 ${krw(offer)} → 실제 ${krw(r.amount)}`};
    });
    const offerTotal=variance.reduce((sum,r)=>sum+r.offer,0);
    const waiting=unansweredDeliveries().filter(({delivery,quote})=>!reportOwner || (delivery.replyOwner||quote.dealOwner)===reportOwner)
      .map(({delivery,quote})=>({...ctx.sources.get(quote.id),when:delivery.updatedAt,owner:delivery.replyOwner||quote.dealOwner,
        verdict:deliveryStep(quote).state,note:deliveryStep(quote).title}));
    const noQuote=ctx.consultations.filter(r=>selected(r)&&r.row.disposition==='진행'&&!r.row.quoteId&&chosen(r));
    const refused=pipeline.filter(r=>r.state==='반려').map(r=>({...r,note:quoteLog(r.row,'반려')[0]?.note}));
    const pendingPO=pipeline.filter(r=>r.row.acceptedOn && !r.row.poReference && data.fieldVisits.some(v=>v.quoteId===r.id));
    const delay=(title,rows)=>line(title,rows,reportMean(rows),`날짜 확인 ${count(rows)}`);
    return cards(card('신규 리드',leads),card('용기 상담',visitsMonth),card('샘플 채택',adopted,count(adopted),'상담 단위'),
      card('초도 발주',converted,count(converted),'선택 월 상담 기준'))+
      section('상담 단계별 도달 현황',`${period} 시작한 용기 상담 중 앞 단계를 모두 거친 비율 · 막대를 누르면 해당 상담을 확인합니다.`,funnel())+
      pair(section('영업 단계별 전환',`${period} 접수 리드와 시작 상담을 각각 추적`,
        rate('리드 → 용기 상담',leads,r=>byLead.has(r.id),'접수 리드'),
        rate('상담 → 샘플 전달',visitsMonth,r=>delivered.has(r.id),'시작 상담'),
        rate('샘플 전달 → 채택',visitsMonth.filter(r=>delivered.has(r.id)),chosen,'전달 상담'),
        rate('채택 → 견적 작성',adopted,r=>!!r.row.quoteId,'채택 상담'),
        rate('견적 작성 → 초도 발주',quoted,ordered,'견적 상담')),
      section('견적 처리와 회신',`${current} · 진행 중인 상담과 최신 견적`,
        line('채택 후 견적 미작성',noQuote,count(noQuote),'',current),
        line('사내 승인 대기',pending,count(pending),pending.length?'최장 '+Math.max(...pending.map(r=>reportDays(r.when,today)))+'일 대기':'',current),
        line('반려 후 수정 대기',refused,count(refused),'',current),
        line('고객 전달 후 회신·협의',replied,count(replied),'모의 전달 포함',current),
        line('회신 대기·재연락',waiting,count(waiting),'회신 담당자 기준',current),
        line('변경 견적',revised,count(revised),'기존 판본 제외',current),
        line('고객 수락 후 발주서 대기',pendingPO,amount(pendingPO),count(pendingPO),current)))+
      pair(section('문의 경로별 전환',`${period} 접수 기준 · 일반 거래 포함`,
        grid(['유입 경로','접수','거래 전환','용기 초도 발주'],group(leads,r=>r.row.source).map(([source,rows])=>[
          escapeHtml(source),cell(source,rows),cell(source+' 거래 전환',rows.filter(valid)),
          cell(source+' 초도 발주',rows.filter(r=>first.has(byLead.get(r.id)?.id)))]))),
      section('평균 소요 기간','첫 연락은 완료한 첫 연락 업무 또는 실제 상담 기록 기준',
        delay('문의 → 첫 연락',firstTouch),delay('문의 → 초도 발주',fromLead),delay('상담 → 초도 발주',orderLag)))+
      section('승인 견적과 실제 발주',`${period} 초도 발주일 기준 · 연결된 최종 승인 견적과 비교`,
        line('견적 대비 발주금액 비율',variance,reportRatio(reportSum(variance),offerTotal),`승인 ${krw(offerTotal)} · 발주 ${amount(variance)}`),
        line('견적보다 적은 금액으로 발주',variance.filter(r=>r.amount<r.offer)));
  }

  function cycleEntries() {
    return packCycles().filter(c=>selected(c.visit)&&c.visit.disposition==='진행').map(c=>{
      const due=c.visit.reorderDue || c.due;
      const state=due?(due<today?'연락일 경과':'연락 예정'):'주기 미정';
      const note=`최근 ${c.last} · ${c.interval?'평균 '+c.interval+'일':'발주일 2회부터 계산'}${c.visit.reorderDue?' · 지정일 우선':''}`;
      return {...ctx.entry('visit',c.visit,due,c.item.name,state,note),cycle:c};
    }).sort((a,b)=>(a.when||'9999').localeCompare(b.when||'9999'));
  }

  function customerReport() {
    const cycles=cycleEntries();
    const late=cycles.filter(r=>r.when && r.when<today);
    const previousYear=String(Number(month.slice(0,4))-1).padStart(4,'0')+'-'+month.slice(5);
    const year=monthly(ctx.allOrders,previousYear);
    const partial=month===today.slice(0,7)&&shiftCalendarDate(today,1).startsWith(month);
    const comparison=partial?`각 월 1~${Number(today.slice(-2))}일 누적 · 짧은 달은 말일까지`:'월 전체 기준';
    const comparable=rows=>reportComparableOrders(ctx,rows);
    const nowMap=Map.groupBy(comparable(orders),customerKey), prevMap=Map.groupBy(comparable(priorOrders),customerKey), yearMap=Map.groupBy(comparable(year),customerKey);
    const clients=[...new Set([...nowMap.keys(),...prevMap.keys(),...yearMap.keys()])].map(key=>{
      const cur=nowMap.get(key)||[], old=prevMap.get(key)||[], past=yearMap.get(key)||[];
      const base=cur[0]||old[0]||past[0];
      const total=reportSum(cur), before=reportSum(old);
      return {cur,old,past,name:company(base),base,total,before,annual:reportSum(past),change:total-before};
    }).sort((a,b)=>b.total-a.total);
    const largest=clients.reduce((max,c)=>Math.max(max,Math.abs(c.change)),0);
    function changeBar(c) {
      const sign=c.change>0?'+':c.change<0?'−':'';
      const value=sign+krw(Math.abs(c.change));
      const relation=c.before?diff(c.total,c.before):c.total?'전월 발주 없음':'변동 없음';
      const rows=[...c.cur,...c.old];
      const size=50*Math.abs(c.change)/(largest||1);
      return `<button type="button" class="rpt-change ${c.change<0?'down':'up'}"
          ${drill(c.name+' 발주 증감',rows,value+' · '+relation,period+' · 전월 비교 · '+comparison)}>
        <b>${value}</b><span class="rpt-change-track"><span style="width:${size}%"></span></span>
        <small>${relation}</small></button>`;
    }
    const decreased=clients.filter(c=>c.before>c.total).map(c=>({...c.base,
      verdict:'전월 대비 '+diff(c.total,c.before),note:`전월 ${krw(c.before)} → 선택 월 ${krw(c.total)}`,amount:c.total}));
    const idle=clients.filter(c=>c.before && !c.total).map(c=>({...c.base,verdict:'선택 월 발주 없음'}));

    const latest=new Map();
    for(const r of ctx.allOrders.filter(selected)) {
      if(!latest.has(r.accountId)||latest.get(r.accountId).when<r.when)latest.set(r.accountId,r);
    }
    const inactive=[...latest.values()].filter(r=>reportDays(r.when,today)>=90);
    const upcoming=cycles.filter(r=>r.when>=today && r.when<=shiftCalendarDate(today,7));
    const unpurchased=ctx.consultations.filter(r=>selected(r)&&r.row.disposition==='진행'&&!first.has(r.id));
    const knownDemand=unpurchased.filter(r=>r.row.monthlyQty).map(r=>({...r,verdict:'예상 월 '+number.format(r.row.monthlyQty)+'개'}));
    const potential=knownDemand.reduce((n,r)=>n+r.row.monthlyQty,0);
    const visitDeals=new Set(data.fieldVisits.map(v=>v.dealId));
    const general=openDeals(data.deals).filter(d=>selected(d)&&!visitDeals.has(d.id)).map(d=>
      ({...ctx.sources.get(d.id),when:d.createdAt,note:d.next}));
    const history=new Map();
    for(const row of ctx.allOrders) {
      if(row.when.slice(0,7)>=month)continue;
      if(!history.has(row.accountId))history.set(row.accountId,new Set());
      for(const item of row.row.items) history.get(row.accountId).add(item.catalogId);
    }
    const newOrders=orders.filter(r=>!history.has(r.accountId));
    const existingOrders=orders.filter(r=>history.has(r.accountId));
    const expansion=existingOrders.flatMap(r=>{
      const fresh=r.row.items.filter(i=>i.catalogId&&!history.get(r.accountId).has(i.catalogId));
      return fresh.length?[{...r,verdict:'첫 구매 품목 · '+fresh.map(i=>i.name).join(', ')}]:[];
    });
    return cards(card('발주 고객사',orders,nowMap.size+'곳',count(orders)+' · '+amount(orders)),
      card('전월 대비 발주 감소',decreased,decreased.length+'곳',partial?'전월 같은 기간과 비교':'용기 발주 금액 기준'),
      reorderCard(),
      card('재주문 연락일 경과',late,late.length+'품목',current,current))+
      pair(section('영업 중인 고객사',current+' · 수주 전 상담과 일반 거래',
        line('용기 상담 진행 중',unpurchased,count(unpurchased),'',current),
        line('예상 월 사용량',knownDemand,number.format(potential)+'개','사용량을 기록한 상담 '+count(knownDemand),current),
        line('일반 거래 진행 중',general,amount(general),count(general),current)),
      section('신규 및 기존 고객 구매',period+' · 이전 월까지의 전체 발주 이력 기준',
        line('첫 구매 고객',newOrders,new Set(newOrders.map(customerKey)).size+'곳'),
        line('기존 고객 발주액',existingOrders,amount(existingOrders)),
        line('기존 고객 신규 품목 발주',expansion)))+
      section('고객사별 발주 추이',`${period} · ${comparison} · 막대는 전월 대비 감소(왼쪽)와 증가(오른쪽)`,
        grid(['고객사','전년 동월','전월','선택 월','전월 대비 증감','전년 대비'],clients.map(c=>[
          cell(c.name,[...c.cur,...c.old,...c.past],c.name,'세 기간 합계 내역'),
          cell(c.name+' 전년 동월',c.past,amount(c.past),packMonthlyLabel(previousYear)),
          cell(c.name+' 전월',c.old,amount(c.old),packMonthlyLabel(prev)),cell(c.name+' 선택 월',c.cur,amount(c.cur)),
          changeBar(c),
          cell(c.name+' 전년 대비',[...c.cur,...c.past],diff(c.total,c.annual),period+' · 전년 동월 비교')
        ])))+
      pair(section('재구매 점검',current,
        line('전월 발주 후 선택 월 미발주',idle,idle.length+'곳',period),
        line('최근 90일 이상 미발주',inactive,inactive.length+'곳','마지막 용기 발주일 기준',current),
        line('7일 이내 재주문 연락',upcoming,upcoming.length+'품목','오늘 포함',current),
        line('재주문 실적',repeats,amount(repeats),period)),
      section('품목별 재주문 연락일','상담 지정일 우선 · 발주일이 2회 이상이면 평균 간격으로 예상',
        ...cycles.map(r=>line(company(r)+' · '+r.subject,[r],r.when||'미정',r.note,current))));
  }

  function sampleReport() {
    const samples=monthly(ctx.samples);
    const picked=r=>r.state==='채택';
    const qty=rows=>number.format(rows.reduce((sum,r)=>sum+r.sample.quantity,0))+'개';
    const changed=samples.filter(r=>['변경 요청','탈락'].includes(r.state));
    const replacements=samples.filter(r=>r.sample.replacesId);
    const waiting=ctx.samples.filter(r=>selected(r)&&r.when&&r.state==='평가 대기'&&r.row.disposition==='진행');
    const grouped=key=>group(samples,key).sort((a,b)=>b[1].length-a[1].length);
    const parts=grouped(r=>[r.sample.spec.part,r.sample.spec.name,r.sample.spec.code].filter(Boolean).join(' · '));
    const models=grouped(r=>[r.sample.spec.model || r.sample.bundle,r.sample.spec.modelCode].filter(Boolean).join(' · '));
    const breakdown=(label,rows,showBar=false)=>[escapeHtml(label),cell(label+' 전달량',rows,qty(rows)),cell(label+' 채택',rows.filter(picked)),
      showBar?barCell(label+' 채택률',rows,percent(rows,picked),rows.filter(picked).length/rows.length):cell(label+' 채택률',rows,percent(rows,picked)),
      cell(label+' 변경·탈락',rows.filter(r=>changed.includes(r)))];
    const columns=['품목','전달량','채택','채택률','변경·탈락'];
    const bundles=group(samples,r=>JSON.stringify([r.id,r.sample.bundle])).map(([,rows])=>{
      const r=rows[0];
      const items=first.get(r.id)?.items || [];
      const sold=rows.every(x=>items.some(i=>i.sampleId?i.sampleId===x.sample.id:i.catalogId===x.sample.itemId && i.bundle===x.sample.bundle));
      return {...r,subject:r.sample.bundle, state:sold?'초도 발주':rows.every(picked)?'전체 채택':rows.some(picked)?'일부 채택':'미채택',
        note:rows.map(x=>x.subject+' '+x.state).join(' · '),sold};
    });
    return cards(card('샘플 전달량',samples,qty(samples),`파트 ${count(samples)}`),
      card('파트 채택률',samples,percent(samples,picked),`전달 ${count(samples)} 중 ${count(samples.filter(picked))}`),
      card('대체 샘플 비율',samples,reportRatio(replacements.length,samples.length),`다시 전달한 파트 ${count(replacements)}`),
      card('평가 회신 대기',waiting,count(waiting),current,current))+
      section('모델별 샘플 성과',`${period} 실제 전달한 파트 건수 기준 · 전달량은 낱개 합계`,
        grid(['모델',...columns.slice(1)],models.map(([name,rows])=>breakdown(name,rows,true))))+
      section('파트별 고객 평가','변경·탈락 건을 열면 고객 의견과 대체 샘플을 확인할 수 있습니다.',
        grid(columns,parts.map(([name,rows])=>breakdown(name,rows))))+
      pair(section('조합별 초도 발주율','같은 상담과 조합명에서 해당 월 전달 파트가 모두 발주된 경우',
        ...group(bundles,r=>r.subject).map(([name,rows])=>rate(name,rows,r=>r.sold,'조합 기준'))),
      section('평가 및 재샘플',period,
        line('변경 요청·탈락',changed),line('대체 샘플 전달',replacements),
        line('일부 파트만 채택',bundles.filter(r=>r.state==='일부 채택')),
        line('평가 확인일 경과',waiting.filter(r=>r.sample.reviewOn && r.sample.reviewOn<today),undefined,current,current)));
  }

  function staffReport() {
    const contacts=monthly(ctx.activity).filter(r=>!r.failed);
    const pending=matchingFollowups(reportOwner,'대기',today).filter(t=>t.targetKind!=='meeting');
    const tasks=pending.map(t=>{
      const source=ctx.sources.get(t.id) || ctx.sources.get(t.visitId || t.targetId);
      const base=t.kind?source:ctx.tasks.find(r=>r.id===t.id);
      return base && {...base,owner:t.owner,when:t.due || '',subject:t.title,state:taskLabel(t,today),note:t.note || t.context || ''};
    }).filter(Boolean);
    const late=tasks.filter(t=>t.when&&t.when<today);
    const measured=monthly(ctx.tasks).filter(r=>r.state==='완료'||(r.state==='대기'&&r.when<today));
    const onTime=r=>r.state==='완료' && r.row.completedAt?.slice(0,10)<=r.when;
    for(const r of measured)r.verdict=onTime(r)?'기한 준수':'기한 경과';
    const wonDays=won.filter(r=>r.row.createdAt).map(r=>({...r,duration:reportDays(r.row.createdAt,r.when)})).filter(r=>r.duration>=0);
    const review=salesReviewRows(reportOwner,today,14);
    const inspect=list=>list.map(x=>({...ctx.sources.get(x.id),when:x.when,verdict:x.contacted?'마지막 연락':'등록일'}));
    const roster=[...data.members,...data.inactiveMembers].filter(m=>!reportOwner||reportOwner===m.id);
    const by=(rows,m)=>rows.filter(r=>r.owner===m.id);
    const maxWon=roster.reduce((max,m)=>Math.max(max,reportSum(by(won,m))),0);
    const rows=roster.map(m=>{
      const values=[leads,closed,won,visitsMonth,converted,contacts,late,tickets,judged,measured,wonDays].map(list=>by(list,m));
      const [l,c,w,v,f,a,d,t,j,b,days]=values;
      if(!reportOwner && values.every(items=>!items.length) && !data.members.includes(m))return null;
      const link=(title,items,value,basis)=>cell(m.name+' · '+title,items,value,basis);
      const owner=escapeHtml(ownerName(m.id));
      return {sale:[owner,link('리드 접수',l),link('리드 전환율',l,percent(l,valid)),
        link('용기 상담',v),link('초도 전환',f),link('수주 / 종료',c,`${w.length} / ${c.length}`),link('평균 수주 기간',days,reportMean(days)),barCell(m.name+' · 수주액',w,amount(w),reportSum(w)/(maxWon||1))],
        work:[owner,link('고객 접촉',a),link('후속 기한 준수',b,percent(b,onTime)),link('기한 경과',d,count(d),current),
          link('티켓 접수',t),link('첫 응대 지연',j.filter(r=>!r.onTime)),link('첫 응대 준수',j,percent(j,r=>r.onTime))]};
    }).filter(Boolean);
    const byKind=group(contacts,r=>r.subject);
    const delays=new Map((data.postponed||[]).map(item=>[item.followupId,item]));
    const postponed=tasks.filter(r=>delays.get(r.id)?.times>=2).map(r=>({...r,verdict:delays.get(r.id).times+'회 연기',note:delays.get(r.id).reason || r.note}));
    return cards(card('용기 상담',visitsMonth),card('고객 접촉 기록',contacts,count(contacts),'전화·방문·이메일 등 활동'),
      card('후속 기한 준수율',measured,percent(measured,onTime),`판정 ${count(measured)} · 회의 업무 제외`),
      card('기한 경과 업무',late,count(late),current,current))+
      section('담당자별 영업 실적',`${period} · 리드 접수일, 상담 시작일, 거래 종료일 기준 · 막대는 최고 수주액 대비 비율`,
        grid(['담당자','리드 접수','전환율','용기 상담','초도 전환','수주 / 종료','평균 수주 기간','수주액'],rows.map(r=>r.sale)))+
      section('활동과 고객 응대','기한 경과는 현재 대기 업무 기준 · 고객 접촉은 활동에 기록된 건수',
        grid(['담당자','고객 접촉','후속 준수율','기한 경과','티켓 접수','첫 응대 지연','첫 응대 준수율'],rows.map(r=>r.work)))+
      pair(section('영업 점검',current,
        line('다음 연락 미정',inspect(review.unscheduled),undefined,'',current),
        line('14일 이상 미접촉',inspect(review.inactive),undefined,'첫 연락 전은 등록일 기준',current),
        hasTeamEdit()?line('2회 이상 반복 연기',postponed,undefined,'',current):''),
      section('접촉 경로별 활동',period+' · 메모와 부재중 제외',...byKind.map(([title,items])=>line(title,items))));
  }

  function serviceReport() {
    const due=ctx.allOrders.filter(r=>selected(r)&&r.row.deliveryOn?.startsWith(month)).map(r=>{
      const actual=received.get(r.id)?.occurredOn;
      return {...r,verdict:`요청 ${r.row.deliveryOn} · ${actual?'납품 '+actual:'미확인'}`,actual};
    });
    const measured=due.filter(r=>r.actual || r.row.deliveryOn<today);
    const onTime=r=>r.actual && r.actual<=r.row.deliveryOn;
    const late=measured.filter(r=>!onTime(r));
    const quality=tickets.filter(r=>r.row.fieldOrderId || r.row.issueKind);
    const open=tickets.filter(r=>r.state!=='해결');
    const hours=field=>tickets.filter(r=>r.row[field]).map(r=>({...r,duration:(Date.parse(r.row[field]+'Z')-Date.parse(r.when+'Z'))/3600000}))
      .filter(r=>r.duration>=0);
    const response=hours('firstResponseAt'),resolution=hours('resolvedAt');
    const byIssue=group(quality,r=>r.row.issueKind || '유형 미지정');
    const byItem=group(quality,r=>r.row.fieldItemCode || '품목 미지정');
    const contactRows=group(quality,customerKey).filter(([,rows])=>rows.length>=2);
    const afterIssue=quality.filter(r=>r.row.fieldOrderId).map(r=>{
      const order=ctx.sources.get(r.row.fieldOrderId);
      const next=ctx.allOrders.filter(o=>!o.row.quoteId && o.row.visitId===order?.row.visitId && o.when>r.when.slice(0,10))
        .sort((a,b)=>a.when.localeCompare(b.when))[0];
      return {...r,verdict:next?'후속 재주문 '+next.when:'후속 재주문 미확인',next};
    });
    return cards(card('납품 기한 준수율',measured,percent(measured,onTime),`판정 ${count(measured)} · 지연 ${count(late)}`),
      card('납품·품질 문의',quality,count(quality),`전체 티켓 ${count(tickets)}`),
      card('첫 응대 기한 준수율',judged,percent(judged,r=>r.onTime),`판정 ${count(judged)}`),
      card('미해결 티켓',open,count(open),'선택 월 접수 기준'))+
      pair(section('납품 요청일 기준',period,line('납품 예정 및 완료',due),line('기한 내 납품',measured.filter(onTime)),
        line('지연 납품',late.filter(r=>r.actual)),line('요청일 경과 후 미확인',late.filter(r=>!r.actual))),
      section('고객지원 처리',`${period}에 접수된 티켓`,
        line('전체 지원 티켓',tickets),line('첫 응대 지연',judged.filter(r=>!r.onTime)),
        line('평균 첫 응대 시간',response,reportMean(response,'시간'),count(response)),
        line('평균 해결 시간',resolution,reportMean(resolution,'시간'),count(resolution))))+
      pair(section('문의 유형별 현황','발주에 연결된 문의 또는 품질 유형이 있는 티켓',...byIssue.map(([type,rows])=>line(type,rows))),
        section('품목별 문의','발주 당시 품목 코드 기준',...byItem.map(([code,rows])=>line(code,rows))))+
      pair(section('반복 문의 고객사','선택 월에 납품·품질 문의가 두 건 이상인 고객사',
        ...contactRows.map(([,rows])=>line(company(rows[0]),rows))),
      section('문의 이후 재주문','발주에 연결된 티켓별로 접수일 다음 날부터 같은 상담에서 발생한 재주문 확인',
        line('재주문 확인',afterIssue.filter(r=>r.next)),line('재주문 미확인',afterIssue.filter(r=>!r.next))));
  }

  const people=owners().concat(data.inactiveMembers.map(m=>({value:m.id,label:m.name+' (비활성)'})));
  const controls=`<input class="select month-input" type="month" name="reportMonth" value="${escapeHtml(month)}" data-report-filter aria-label="보고 월">
    ${select('reportOwner',people,reportOwner,'data-report-filter aria-label="보고 담당자"','전체 담당자')}`;
  const navigation=reportTabs.map((title,i)=>`<button type="button" data-report-tab="${i}" aria-pressed="${i===reportTab}">${title}</button>`).join('');
  const body=[overviewReport,conversionReport,customerReport,sampleReport,staffReport,serviceReport][reportTab]();
  reportDetails={ctx,records,scope};
  return heading('운영 리포트','그래프나 지표를 선택하면 집계된 고객사와 영업 이력, 다음 업무를 확인할 수 있습니다.',controls)+
    `<div class="rpt"><nav class="rpt-tabs" aria-label="운영 리포트 분석 항목">${navigation}</nav>
      <div class="rpt-view" aria-label="${reportTabs[reportTab]}">${body}</div>
      <details class="report-help"><summary>지표 집계 기준</summary><div class="report-notes">
        <p>날짜는 한국 시간 기준입니다. ‘현재’ 표시는 보고 월과 관계없이 오늘 확인할 업무입니다. 담당자는 각각의 리드·상담·거래·업무에 지정된 사람을 따릅니다.</p>
        <p>리드 전환율은 접수 월의 리드 중 거래에 연결된 비율입니다. 수주율은 해당 월 수주 건수를 수주와 거래 무산 건수의 합으로 나눕니다. 용기 발주액은 부가세 포함 원 단위입니다.</p>
        <p>수주 추이는 선택 월을 포함한 6개월의 거래 종료일 기준입니다. 월이나 금액은 해당 월 전체, 막대 색상은 해당 월의 유형별 거래, 범례는 6개월 유형별 거래를 엽니다. 초도 발주·재주문에 연결되지 않은 수주는 일반 거래입니다.</p>
        <p>진행 견적은 현재 진행 거래의 최신 견적만 집계합니다. 금액 또는 건수 비중을 선택할 수 있으며 값이 있는 항목이 둘 이상일 때만 도넛을 표시합니다.</p>
        <p>용기 상담은 시작 월을 기준으로 현재 결과를 보여줍니다. 파트 하나 이상을 채택하면 채택 상담으로 봅니다. 발주는 발주일, 초도 후 재주문은 해당 초도 상담의 후속 주문 기준입니다.</p>
        <p>후속 기한은 선택 월이 기한인 등록 업무 중 완료 또는 기한 경과 건을 판정합니다. 납품은 요청일 기준으로 납품 기록이 있거나 요청일이 지난 건을 판정합니다.</p>
        <p>첫 응대는 접수 월 기준으로 응대 또는 기한이 지난 티켓을 판정합니다. 최초 응대 당시 기한을 사용하며 없으면 현재 기한을 사용합니다. 판정 대상이 없으면 —로 표시합니다.</p>
      </div></details></div>`;
}

function reportSource(r) {
  if(r.kind==='activity') return r.target || (r.accountId && {kind:'account',id:r.accountId});
  return r;
}

function reportLink(row,label) {
  const source=reportSource(row);
  if(!source) return escapeHtml(label);
  const kind=({visit:'pack-visit',order:'pack-purchase'})[source.kind] || source.kind;
  return recordLink(kind,source.id,label);
}

function reportNext(ctx,rows) {
  const actions=new Map();
  function add(key,title,due,owner,html) {
    if(!actions.has(key)) actions.set(key,{title,due,owner,html});
  }
  const customerId=rows[0].accountId;
  const inScope=r=>ctx.customerKey(r)===ctx.customerKey(rows[0]);
  const pending=ctx.tasks.filter(r=>inScope(r)&&r.state==='대기');
  const showTask=r=>add('work/'+r.id,r.subject,r.when,r.owner,reportLink(r,r.subject));
  function step(r) {
    if(!r)return;
    if(r.kind==='followup') {
      if(r.state==='대기')showTask(r);
      return;
    }
    const item=r.row;
    if(!item)return;
    if(r.kind==='lead' && item.status==='상담 종료')return;
    if(r.kind==='lead' && ctx.byLead.has(r.id))return step(ctx.visitIndex.get(ctx.byLead.get(r.id).id));
    if(r.kind==='lead' && item.dealId)return step(ctx.sources.get(item.dealId));
    const resolve={visit:packNextStep,order:packOrderNextStep,deal:dealNextStep,quote:quoteNextStep,ticket:ticketNextStep,lead:leadNextStep};
    if(!resolve[r.kind] || (r.kind==='ticket'&&item.status==='해결') || (r.kind==='deal'&&item.stage==='실주') ||
      (r.kind==='visit'&&item.disposition==='종료')) return;
    const next=resolve[r.kind](item);
    if(!next?.title || ['처리 완료','상담 종료','거래 무산 처리 완료','후속 발주 등록 완료'].includes(next.title))return;
    const work=pending.find(t=>t.id===next.id || (t.subject===next.title&&t.when===next.due&&t.owner===next.owner));
    if(work)return showTask(work);
    const html=next.command?nextStepCell(next,r.kind,r.id,false):reportLink(r,next.title);
    add([next.title,next.owner,next.due,next.id || r.id].join('/'),next.title,next.due,next.owner || r.owner,html);
  }
  for(const row of rows) {
    if(row.cycle && row.when) add('cycle/'+row.id+row.subject,row.subject,row.when,row.owner,reportLink(row,'재주문 연락 · '+row.subject));
    step(reportSource(row));
  }
  pending.forEach(showTask);
  if(customerId) {
    ctx.consultations.filter(r=>inScope(r)&&r.row.disposition==='진행').forEach(step);
    ctx.tickets.filter(r=>inScope(r)&&r.state!=='해결').forEach(step);
    for(const deal of openDeals(data.deals)) {
      if(deal.accountId===customerId && !data.fieldVisits.some(v=>v.dealId===deal.id))step(ctx.sources.get(deal.id));
    }
  }
  const items=[...actions.values()].sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));
  return `<section class="rpt-next"><h3>다음 업무</h3>${items.map(a=>{
    const overdue=a.due && a.due.slice(0,10)<ctx.today;
    return `<div>${a.html}<small>${escapeHtml(ownerName(a.owner))} · ${escapeHtml(a.due?fullDate(a.due):'기한 미정')} ${overdue?badge('기한 경과'):''}</small></div>`;
  }).join('') || '<p>현재 연결된 다음 업무가 없습니다.</p>'}</section>`;
}

function reportHistory(ctx,row) {
  const match=r=>ctx.customerKey(r)===ctx.customerKey(row);
  const events=[];
  const add=(date,type,subject,note,r)=>{
    if(date)events.push({date,type,subject,note,r});
  };
  const contents=list=>list.map(i=>i.name+' '+number.format(i.quantity)+'개').join(' · ');
  for(const r of ctx.leads.filter(match)) add(r.when,'리드 접수',r.subject,[r.note,r.row.note].filter(Boolean).join(' · '),r);
  for(const r of ctx.consultations.filter(match)){
    const v=r.row;
    add(r.when,'용기 상담',r.subject,[v.channel,v.modelInterest,v.monthlyQty?'예상 월 '+number.format(v.monthlyQty)+'개':'',v.needs,v.dispositionNote].filter(Boolean).join(' · '),r);
    for(const s of packSamplesFor(v.id)){
      add(s.deliveredOn || s.plannedOn,s.deliveredOn?'샘플 전달':'전달 계획',s.spec.name,
        [s.bundle,number.format(s.quantity)+'개',s.replacesId?'대체 샘플':'',s.status,s.feedback].filter(Boolean).join(' · '),r);
      for(const h of s.history || []) add(h.date,'샘플 평가',s.spec.name+' · '+h.status,h.feedback,r);
    }
    for(const d of packDesignFor(v))add(d.createdAt,'맞춤 개발',d.title+' · '+d.stage,d.spec,r);
  }
  for(const r of ctx.activity.filter(match))add(r.when,r.subject,ownerName(r.owner),r.note,r);
  for(const a of data.activities) {
    if(a.type==='메모' && (row.accountId?a.accountId===row.accountId:a.recordId===ctx.customerKey(row)))
      add(activityWhen(a),'메모',ownerName(a.owner),a.text);
  }
  if(row.accountId) {
    const deals=data.deals.filter(d=>d.accountId===row.accountId);
    const ids=new Set(deals.map(d=>d.id));
    for(const d of deals) {
      const r=ctx.sources.get(d.id);
      add(d.createdAt,'거래 등록',d.name,ownerName(d.owner),r);
      if(d.closedAt)add(d.closedAt,stageLabel(d.stage),d.name,[krw(r.amount),d.outcome].filter(Boolean).join(' · '),r);
    }
    for(const q of data.quotes.filter(q=>ids.has(q.dealId))) {
      const ref={kind:'quote',id:q.id};
      const title=`${q.title} · V${q.revision || 1}`;
      const events=data.quoteEvents.filter(e=>e.quoteId===q.id);
      add(q.createdAt,'견적 작성',title,[krw(q.total),q.changeReason].filter(Boolean).join(' · '),ref);
      for(const e of events) {
        if(['초안 생성','요청 업무 연결','검토 지정'].includes(e.action))continue;
        add(e.date,e.action,title,e.note,ref);
      }
      if(q.acceptedOn && !events.some(e=>e.action==='고객 수락'))add(q.acceptedOn,'고객 수락',title,krw(q.total),ref);
      for(const d of data.quoteDeliveries.filter(d=>d.quoteId===q.id))add(d.updatedAt,'견적 발송',title,quoteDeliveryLabels[d.status],ref);
    }
    for(const c of data.contracts.filter(c=>c.accountId===row.accountId))add(c.createdAt,'계약',c.title,c.status,{kind:'contract',id:c.id});
  }
  for(const r of ctx.allOrders.filter(match)) {
    add(r.when,r.row.quoteId?'초도 발주':'재주문',r.subject,krw(r.amount)+' · '+contents(r.row.items),r);
    const receipt=ctx.received.get(r.id);
    if(receipt)add(receipt.occurredOn,'납품 확인',r.subject,receipt.note,r);
  }
  for(const r of ctx.tickets.filter(match)) {
    add(r.when,'문의 접수',r.subject,[r.row.issueKind,r.row.fieldItemCode,r.row.note].filter(Boolean).join(' · '),r);
    add(r.row.firstResponseAt,'첫 응대',r.subject,r.verdict,r);
    add(r.row.resolvedAt,'문의 해결',r.subject,r.row.resolution,r);
  }
  for(const r of ctx.tasks.filter(match))add(r.row.completedAt,'후속 업무 완료',r.subject,r.row.note,r);
  events.sort((a,b)=>b.date.localeCompare(a.date));
  return `<section class="rpt-history"><h3>상세 영업 이력 · ${events.length}건</h3><ol>${events.map(e=>
    `<li><small>${escapeHtml(fullDate(e.date))} · ${escapeHtml(e.type)}</small>${e.r?reportLink(e.r,e.subject):escapeHtml(e.subject)}
      ${e.note?`<p>${escapeHtml(e.note)}</p>`:''}</li>`).join('')}</ol></section>`;
}

function showReportList(id,back) {
  const {records,ctx,scope}=reportDetails;
  const metric=records[id];
  if(!metric)return;
  const groups=metric.groups ??= [...Map.groupBy(metric.rows,ctx.customerKey).values()];
  const markup=groups.map((rows,index)=>{
    const r=rows[0];
    const info=[r.verdict,r.state,r.subject,r.amount?krw(r.amount):'',reportDuration(r)].filter(Boolean);
    return `<button type="button" class="rpt-choice" data-report-group="${index}" data-report-id="${id}">
      <span><strong>${escapeHtml(ctx.company(r))}</strong><small>${escapeHtml(info.join(' · '))}</small></span>
      <span>${rows.length>1?rows.length+'건 ':''}›</span></button>`;
  }).join('');
  openDialog(`${metric.title} · ${metric.value}`,`${metric.basis} · ${scope} · ${metric.rows.length}건`,
    `<div class="rpt-list">${markup || '<p class="empty">이 지표에 해당하는 기록이 없습니다.</p>'}</div>`);
  if(back!=null) dialog.querySelector(`[data-report-group="${back}"]`)?.focus();
}

function reportDuration(row) {
  return row.duration==null?'':row.duration.toFixed(1)+(row.kind==='ticket'?'시간':'일');
}

function showReportCustomer(id,index) {
  const {ctx,records}=reportDetails;
  const metric=records[id];
  const rows=metric.groups[index];
  if(!rows)return;
  const r=rows[0];
  const evidence=rows.map(item=>`<li>${reportLink(item,item.subject)} ${badge(item.state)}
    <small>${escapeHtml([item.verdict,item.when?fullDate(item.when):'',ownerName(item.owner),item.amount?krw(item.amount):'',
      reportDuration(item)].filter(Boolean).join(' · '))}</small>
    ${item.note?`<p>${escapeHtml(item.note)}</p>`:''}</li>`).join('');
  openDialog(ctx.company(r),metric.title+' · '+metric.basis,`<div class="rpt-detail">
    <div class="rpt-links"><button type="button" class="button" data-report-back="${index}" data-report-id="${id}">‹ 고객 목록</button>
    ${r.accountId?recordLink('account',r.accountId,'고객사 상세 보기'):'고객사 연결 전'}</div>
    ${reportNext(ctx,rows)}
    <section><h3>집계 근거 · ${rows.length}건</h3><ul>${evidence}</ul></section>
    ${reportHistory(ctx,r)}</div>`,r.owner);
}

document.addEventListener('click',event=>{
  if(currentRoute()!=='reports')return;
  // The matching legend button provides the keyboard and touch alternative for each arc.
  const slice=event.target.closest('[data-report-slice]');
  const el=slice?slice.closest('.rpt-composition').querySelector(`[data-report-key="${slice.dataset.reportSlice}"]`):event.target.closest('button');
  if(!el)return;
  const {reportTab:tab,reportMetric,reportId,reportGroup,reportBack,reportChart,reportUnit}=el.dataset;
  if(reportUnit!=null) {
    reportBasis[reportChart]=reportUnit;
    render();
    main.querySelector(`[data-report-chart="${reportChart}"][data-report-unit="${reportUnit}"]`)?.focus({preventScroll:true});
  } else if(tab!=null) {
    reportTab=Number(tab);
    render();
    main.querySelector(`[data-report-tab="${tab}"]`)?.focus({preventScroll:true});
  } else if(reportMetric!=null)showReportList(Number(reportMetric));
  else if(reportGroup!=null)showReportCustomer(Number(reportId),Number(reportGroup));
  else if(reportBack!=null)showReportList(Number(reportId),Number(reportBack));
});
