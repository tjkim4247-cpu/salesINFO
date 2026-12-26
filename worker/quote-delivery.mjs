function quoteMailMode(env) {
  if (env.SALESINFO_LOCAL_QUOTE_MAIL === true) return 'simulation';
  return emailReady(env) ? 'live' : 'unconfigured';
}

function quoteMailAddress(value) {
  const address = email({ email: value });
  if (!address || /[<>,;:"()\[\]\\]/.test(address)) fail(422, '견적서에 저장된 수신 이메일을 확인해 주세요.');
  return address;
}

function defaultQuoteMail(quote) {
  return {
    subject: `[salesINFO 견적서] ${quote.title.replace(/\s+/g, ' ')}`,
    message: `안녕하세요, ${quote.customerContact}님.\n\n${quote.title} 견적서를 PDF로 첨부합니다.\n견적 총액: ${cents.format(quote.total)}원 (부가세 포함)\n견적 유효일: ${quote.validUntil}\n\n검토 후 문의 사항이 있으면 회신해 주세요.\n감사합니다.`,
  };
}

function quoteMailDraft(subject, message) {
  if (subject === undefined && message === undefined) return null;
  if (typeof subject !== 'string' || !subject.trim() || subject.length > 180 || /[\x00-\x1f\x7f\u2028\u2029]/.test(subject)) {
    fail(422, '이메일 제목을 한 줄로 180자까지 입력해 주세요.');
  }
  if (typeof message !== 'string' || !message.trim() || message.length > 4000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message)) {
    fail(422, '이메일 본문을 4,000자까지 입력해 주세요.');
  }
  return { subject, message: message.replace(/\r\n?/g, '\n') };
}

const quoteEmailTokens = {
  '고객사명': quote => quote.customerName,
  '수신 담당자': quote => quote.customerContact,
  '견적 금액': quote => `${cents.format(quote.total)}원`,
};

function fillQuoteEmailTokens(text, quote, oneLine = false) {
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, label) => {
    if (!Object.hasOwn(quoteEmailTokens, label)) fail(422, `지원되는 자동 채움 항목을 사용해 주세요. (${Object.keys(quoteEmailTokens).join(', ')})`);
    const value = quoteEmailTokens[label](quote);
    return oneLine ? value.replace(/\s+/g, ' ') : value;
  });
}

function validateQuoteEmailTokens(text) {
  const withoutTokens = text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (token, label) => Object.hasOwn(quoteEmailTokens, label) ? '' : token);
  if (/\{\{|\}\}/.test(withoutTokens)) fail(422, '자동 채움 표시는 {{고객사명}}, {{수신 담당자}}, {{견적 금액}} 형식으로 입력해 주세요.');
}

function renderQuoteEmailTemplate(template, quote) {
  return quoteMailDraft(fillQuoteEmailTokens(template.subject, quote, true), fillQuoteEmailTokens(template.message, quote));
}

function quoteEmailTemplateSummary({ id, kind, name, version }) {
  return { id, kind, name, version };
}

async function availableQuoteEmailTemplate(db, user, id) {
  if (typeof id !== 'string' || !/^Q[TG]-[A-F0-9]{32}$/.test(id)) fail(404, '이메일 템플릿을 찾을 수 없습니다.');
  const template = await (id.startsWith('QG-')
    ? statement(db, `SELECT id, name, version, subject, message, 'shared' AS kind FROM shared_quote_email_templates
      WHERE id = ? AND active = 1`, [id])
    : statement(db, `SELECT id, name, 1 AS version, subject, message, 'personal' AS kind FROM quote_email_templates
      WHERE id = ? AND owner = ?`, [id, user.id])).first();
  if (!template) fail(404, '사용할 수 있는 이메일 템플릿을 찾을 수 없습니다.');
  return template;
}

async function captureQuoteEmailTemplate(db, user, quoteId, mode, selection) {
  if (selection === undefined) return '';
  if (!selection || typeof selection !== 'object' || Array.isArray(selection)) fail(422, '적용한 이메일 템플릿을 확인해 주세요.');
  if (selection.deliveryId !== undefined) {
    const id = field(selection, 'deliveryId', '이전 발송 기록', 35, true);
    const delivery = await statement(db, `SELECT templateSnapshot FROM quote_deliveries
      WHERE id = ? AND quoteId = ? AND mode = ? AND status = 'failed'`, [id, quoteId, mode]).first();
    if (!delivery?.templateSnapshot) fail(409, '이전 발송의 템플릿을 가져올 수 없습니다. 발송 화면을 다시 열어 주세요.');
    return delivery.templateSnapshot;
  }
  const template = await availableQuoteEmailTemplate(db, user, selection.id);
  if (template.version !== selection.version) fail(409, '이메일 템플릿이 변경되었습니다. 템플릿을 다시 적용해 주세요.');
  return JSON.stringify(template);
}

function quoteEmailTemplateValues(values) {
  const name = field(values, 'name', '템플릿 이름', 80, true);
  if (/[\x00-\x1f\x7f\u2028\u2029]/.test(name)) fail(422, '템플릿 이름을 한 줄로 입력해 주세요.');
  const draft = quoteMailDraft(values.subject ?? '', values.message ?? '');
  validateQuoteEmailTokens(draft.subject);
  validateQuoteEmailTokens(draft.message);
  return { name, nameKey: keyFor(name), ...draft };
}

async function createQuoteEmailTemplate(db, user, values) {
  const { name, nameKey, subject, message } = quoteEmailTemplateValues(values);
  const id = idFor('QT');
  const result = await statement(db, `INSERT INTO quote_email_templates (id, owner, name, nameKey, subject, message, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner, nameKey) DO NOTHING`,
  [id, user.id, name, nameKey, subject, message, time()]).run();
  if (result.meta.changes !== 1) fail(409, '같은 이름의 이메일 템플릿이 이미 있습니다.');
  return { id, name };
}

async function quoteEmailDetails(db, env, user, id, deliveryId, templateId, resendOf) {
  const quote = await findQuote(db, id);
  const deal = await record(db, 'deal', quote.dealId);
  if (deliveryId !== null) {
    if (!/^QM-[A-F0-9]{32}$/.test(deliveryId)) fail(404, '견적 발송 기록을 찾을 수 없습니다.');
    const delivery = await statement(db, `SELECT id, recipient, status, subject, message, templateSnapshot, (attachmentPdf <> '') AS hasPdf
      FROM quote_deliveries WHERE id = ? AND quoteId = ?`, [deliveryId, id]).first();
    if (!delivery) fail(404, '견적 발송 기록을 찾을 수 없습니다.');
    const { templateSnapshot, ...saved } = delivery;
    return templateSnapshot ? { ...saved, template: JSON.parse(templateSnapshot) } : saved;
  }
  checkEditor(user, deal);
  if (quote.status !== '승인') fail(409, '승인된 견적서만 발송할 수 있습니다.');
  const mode = quoteMailMode(env);
  if (mode === 'unconfigured') fail(503, '견적서 발송에 필요한 Resend 설정을 확인해 주세요.');
  const last = await statement(db, `SELECT id, subject, message, status, templateSnapshot, resendOf,recipient FROM quote_deliveries WHERE quoteId = ? AND mode = ?
    ORDER BY (status <> 'failed') DESC, rowid DESC LIMIT 1`, [id, mode]).first();
  if (['accepted', 'simulated'].includes(last?.status) && resendOf!==last.id) fail(409, '이미 발송한 견적서입니다. 견적 이력을 확인해 주세요.');
  const locked = ['sending', 'uncertain'].includes(last?.status);
  const legacy = locked && !last.subject;
  const draft = last?.subject ? { subject: last.subject, message: last.message } : defaultQuoteMail(quote);
  if (last?.templateSnapshot && !resendOf) draft.template = { ...quoteEmailTemplateSummary(JSON.parse(last.templateSnapshot)), deliveryId: last.id };
  if (templateId !== null) {
    if (locked) fail(409, '기존 발송의 결과를 확인 중입니다.');
    const template = await availableQuoteEmailTemplate(db, user, templateId);
    return { ...renderQuoteEmailTemplate(template, quote), template: quoteEmailTemplateSummary(template) };
  }
  if (locked) return {...draft,locked,legacy,...(last.resendOf?{resendOf:last.resendOf}:{}),
    ...(last.recipient!==quote.recipientEmail?{sendTo:last.recipient}:{})};
  const [personal, shared, defaultResult] = await db.batch([
    statement(db, 'SELECT id, name FROM quote_email_templates WHERE owner = ? ORDER BY nameKey, id', [user.id]),
    db.prepare('SELECT id, name FROM shared_quote_email_templates WHERE active = 1 ORDER BY nameKey, id'),
    db.prepare(`SELECT t.id, t.name, t.version, t.subject, t.message, 'shared' AS kind FROM shared_quote_email_default d
      JOIN shared_quote_email_templates t ON t.id = d.templateId WHERE d.id = 1 AND t.active = 1`),
  ]);
  const response = { ...draft, locked, legacy, templates: personal.results, sharedTemplates: shared.results, defaultTemplateId: '' };
  const preferred = defaultResult.results[0];
  if (last?.subject || !preferred) return response;
  try {
    return { ...response, ...renderQuoteEmailTemplate(preferred, quote),
      template: quoteEmailTemplateSummary(preferred), defaultTemplateId: preferred.id };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 422) throw error;
    return { ...response, defaultTemplateUnavailable: true };
  }
}

function quoteMailContent(quote, address, from, delivery) {
  const emailContent = delivery.subject
    ? { subject: delivery.subject, text: delivery.message }
    : { subject: defaultQuoteMail(quote).subject, html: renderQuoteDocument(quote, false) };
  return {
    from, to: [address], ...emailContent,
    attachments: [{ filename: quotePdfFilename(quote.id), content: delivery.attachmentPdf }],
  };
}

async function claimQuoteDelivery(db, quote, user, address, mode, draft, template, plan, resendOf) {
  const active=await statement(db,"SELECT * FROM quote_deliveries WHERE quoteId=? AND mode=? AND resendOf=? AND status<>'failed'",[quote.id,mode,resendOf]).first();
  if (active && active.recipient!==address) fail(409,'기존 발송 수신자를 확인해 주세요.');
  if (resendOf && !active) {
    const last=await statement(db,"SELECT id FROM quote_deliveries WHERE quoteId=? AND mode=? AND status<>'failed' ORDER BY rowid DESC LIMIT 1",[quote.id,mode]).first();
    if (last?.id!==resendOf) fail(409,'최신 이메일 이력에서 재전달해 주세요.');
  }
  if (!active) {
    const id = idFor('QM');
    const templateSnapshot = await captureQuoteEmailTemplate(db, user, quote.id, mode, template);
    const attachmentPdf = pdfToBase64(await renderQuotePdf(quote));
    const stamp = time();
    const mail = draft ?? defaultQuoteMail(quote);
    const result = await statement(db, `INSERT INTO quote_deliveries
      (id, quoteId, actor, recipient, mode, status, createdAt, updatedAt, attachmentPdf, subject, message, templateSnapshot,replyDue,replyOwner,deliveryNote,resendOf)
      SELECT ?, ?, ?, ?, ?, 'sending', ?, ?, ?, ?, ?, ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM quotes WHERE id=? AND version=? AND acceptedOn='') AND NOT EXISTS (SELECT 1 FROM quotes WHERE previousId=?) ON CONFLICT DO NOTHING`,
    [id, quote.id, user.id, address, mode, stamp, stamp, attachmentPdf, mail.subject, mail.message, templateSnapshot,plan.due,plan.owner,plan.memo,resendOf,quote.id,quote.version,quote.id]).run();
    if (result.meta.changes !== 1) fail(409, '다른 발송 요청을 처리 중입니다. 잠시 뒤 견적 이력을 확인해 주세요.');
    return { id, status: 'sending', updatedAt: stamp, attachmentPdf, ...mail };
  }
  if (draft && (active.subject !== draft.subject || active.message !== draft.message)) {
    fail(409, '이미 저장된 발송 내용이 있습니다. 견적 이력을 다시 열어 확인해 주세요.');
  }
  if (['accepted', 'simulated'].includes(active.status)) return active;
  if (!active.attachmentPdf) fail(409, '이전 견적 발송 건의 접수 여부를 메일 서비스에서 확인해 주세요.');
  const now = new Date();
  const stamp = time(now);
  if (active.status === 'sending' && now - Date.parse(`${active.updatedAt}+09:00`) < 60_000) {
    fail(409, '발송 요청을 처리 중입니다. 잠시 뒤 견적 이력을 확인해 주세요.');
  }
  // Leave a safety margin within the provider's idempotency window after an uncertain response.
  if (now - Date.parse(`${active.createdAt}+09:00`) >= 23 * 60 * 60_000) {
    fail(409, '이전 발송 결과를 확인할 수 없습니다. 중복 발송을 피하려면 메일 서비스에서 이전 요청을 확인해 주세요.');
  }
  const result = await statement(db, `UPDATE quote_deliveries SET status = 'sending', actor = ?, detail = '', updatedAt = ?
    WHERE id = ? AND status = ? AND updatedAt = ?`, [user.id, stamp, active.id, active.status, active.updatedAt]).run();
  if (result.meta.changes !== 1) fail(409, '다른 발송 요청을 처리 중입니다. 잠시 뒤 견적 이력을 확인해 주세요.');
  return { ...active, status: 'sending', updatedAt: stamp, recovering: true };
}

async function sendQuoteMail(env, id, content) {
  const uncertain = { status: 'uncertain', detail: '메일 서비스의 응답을 확인하지 못했습니다. 다시 요청하면 같은 발송 건을 확인합니다.' };
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `quote/${id}` },
      body: JSON.stringify(content),
    });
    if (!response.ok) {
      if (response.status < 400 || response.status >= 500 || [408, 409].includes(response.status)) return uncertain;
      return { status: 'failed', detail: `메일 서비스가 요청을 거절했습니다. (HTTP ${response.status})` };
    }
    const receipt = await response.json();
    if (typeof receipt?.id !== 'string' || !receipt.id) return uncertain;
    return { status: 'accepted', providerId: receipt.id.slice(0, 120), detail: 'Resend가 발송 요청을 접수했습니다.' };
  } catch { return uncertain; }
}

async function deliverQuote(db, env, user, values) {
  const {id,version,confirmed,subject,message,template}=values;
  if (confirmed !== true) fail(422, '수신자, 이메일 내용과 견적서를 확인해 주세요.');
  const quote = await findQuote(db, id);
  const deal=await record(db,'deal',quote.dealId);
  checkEditor(user,deal);
  requireVersion(quote, version);
  await requireCurrentQuote(db,quote);
  if (quote.status !== '승인') fail(409, '승인된 견적서만 발송할 수 있습니다.');
  if (quote.acceptedOn) fail(409,'이미 고객이 수락한 견적입니다.');
  const resendOf=field(values,'resendOf','이전 이메일',35);
  const plan=await deliveryPlan(db,user,deal,values,time());
  let address=quoteMailAddress(quote.recipientEmail);
  if (values.sendTo && values.sendTo!==address) {
    address=quoteMailAddress(values.sendTo);
    if (!await statement(db,`SELECT 1 FROM contacts WHERE accountId=? AND lower(email)=lower(?)
      UNION ALL SELECT 1 FROM accounts WHERE id=? AND lower(email)=lower(?)`,[deal.accountId,address,deal.accountId,address]).first())
      fail(422,'같은 고객사에 등록된 이메일을 선택해 주세요.');
  }
  const mode = quoteMailMode(env);
  if (mode === 'unconfigured') fail(503, '견적서 발송에 필요한 Resend 설정을 확인해 주세요.');
  const draft = quoteMailDraft(subject, message);
  if (template !== undefined && !draft) fail(422, '적용한 템플릿의 제목과 본문을 확인해 주세요.');
  const delivery = await claimQuoteDelivery(db, quote, user, address, mode, draft, template,plan,resendOf);
  if (delivery.status !== 'sending') return { id: delivery.id, status: delivery.status, detail: delivery.detail };
  const content = quoteMailContent(quote, address, env.SALESINFO_MAIL_FROM, delivery);
  const attempt = mode === 'simulation' ? { status: 'simulated', detail: '로컬 모의 발송을 완료했습니다.' } : await sendQuoteMail(env, delivery.id, content);
  const result = delivery.recovering && attempt.status === 'failed'
    ? { status: 'uncertain', detail: `${attempt.detail} 이전 요청의 접수 여부는 확인되지 않았습니다.` } : attempt;
  const saved = await statement(db, `UPDATE quote_deliveries SET status = ?, providerId = ?, detail = ?, updatedAt = ?
    WHERE id = ? AND status = 'sending' AND updatedAt = ?`, [result.status, result.providerId || '', result.detail, time(), delivery.id, delivery.updatedAt]).run();
  if (saved.meta.changes !== 1) fail(409, '발송 결과를 확인하려면 최신 견적 이력을 다시 열어 주세요.');
  return { id: delivery.id, status: result.status, detail: result.detail };
}
