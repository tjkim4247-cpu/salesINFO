let quotePdfFont;

function bytesFromBase64(value) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

function pdfToBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return btoa(binary);
}

async function loadQuotePdfFont(env) {
  if (!quotePdfFont) {
    let source = quotePdfFontSource ? new Blob([bytesFromBase64(quotePdfFontSource)]).stream() : null;
    if (!source && env.PDF_ASSETS) {
      const asset = await env.PDF_ASSETS.fetch('https://salesinfo-assets.local/quote-font.gz');
      if (asset.ok) source = asset.body;
    }
    if (!source) fail(503, '견적 PDF 글꼴을 불러오지 못했습니다.');
    quotePdfFont = await new Response(source.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return quotePdfFont;
}

function drawQuotePdf(doc, quote) {
  const margin = 44;
  const right = doc.page.width - margin;
  const width = right - margin;
  const ink = '#172641';
  const blue = '#2452B8';
  const muted = '#465975';
  const rule = '#DCE4F0';
  const won = amount => `${cents.format(amount)}원`;

  function text(value, x, y, size, color, options = {}) {
    doc.fontSize(size).fillColor(color).text(value, x, y, options);
  }

  function ensureRoom(height) {
    if (doc.y + height <= doc.page.maxY()) return false;
    doc.addPage();
    text(`salesINFO 견적서 · ${quote.id}`, margin, margin, 9, muted);
    doc.moveDown(1.2);
    return true;
  }

  text('salesINFO', margin, margin, 12, blue);
  text('견적서', margin, doc.y + 9, 26, ink);
  text(quote.title, margin, doc.y + 3, 15, ink, { width });
  text(`견적 번호 ${quote.id}    ·    유효일 ${quote.validUntil}`, margin, doc.y + 6, 9, muted);
  doc.moveTo(margin, doc.y + 10).lineTo(right, doc.y + 10).lineWidth(1.5).stroke(blue);
  doc.y += 23;

  text('수신 정보', margin, doc.y, 12, blue);
  doc.y += 5;
  const recipient = [
    ['고객사', quote.customerName], ['수신 담당자', quote.customerContact], ['담당 업무', quote.recipientDuty],
    ['직책', quote.recipientPosition], ['전화번호', quote.recipientPhone], ['이메일', quote.recipientEmail],
  ];
  for (const [label, value] of recipient) {
    const y = doc.y;
    text(label, margin, y, 10, muted, { width: 88 });
    text(value || '—', margin + 93, y, 10, ink, { width: width - 93 });
    doc.y += 3;
  }
  doc.y += 15;

  const columnWidths = [229, 57, 101, width - 387];
  function drawTableRow(values, height, heading = false) {
    const y = doc.y;
    if (heading) doc.rect(margin, y, width, height).fill('#EEF3FA');
    let x = margin;
    values.forEach((value, index) => {
      text(value, x + 8, y + 6, 10, heading ? blue : ink,
        { width: columnWidths[index] - 16, align: index === 0 ? 'left' : 'right' });
      x += columnWidths[index];
    });
    doc.moveTo(margin, y + height).lineTo(right, y + height).lineWidth(0.6).stroke(rule);
    doc.y = y + height;
  }
  const tableHeading = () => drawTableRow(['품목', '수량', '단가', '공급 금액'], 24, true);
  ensureRoom(54);
  tableHeading();
  for (const item of JSON.parse(quote.itemsJson)) {
    const label = [item.name, quoteItemDetails(item)].filter(Boolean).join('\n');
    const rowHeight = Math.max(24, doc.fontSize(10).heightOfString(label, { width: columnWidths[0] - 16 }) + 12);
    if (ensureRoom(rowHeight)) tableHeading();
    drawTableRow([label, cents.format(item.quantity), won(item.unitPrice), won(item.quantity * item.unitPrice)], rowHeight);
  }

  ensureRoom(101);
  doc.y += 14;
  text(`공급가액  ${won(quote.net)}`, margin, doc.y, 10, ink, { width, align: 'right' });
  text(`부가세 (${quote.taxRate}%)  ${won(quote.tax)}`, margin, doc.y + 3, 10, ink, { width, align: 'right' });
  doc.rect(margin, doc.y + 7, width, 31).fill('#EEF3FA');
  text(`합계  ${won(quote.total)}`, margin + 10, doc.y + 13, 15, blue, { width: width - 20, align: 'right' });
  doc.y += 18;

  if (quote.note) {
    ensureRoom(52);
    text('견적 조건', margin, doc.y, 12, blue);
    text(quote.note, margin, doc.y + 5, 10, ink, { width, lineGap: 3 });
  }
}

async function renderQuotePdf(quote, env) {
  const font = await loadQuotePdfFont(env);
  const PDFDocument = loadQuotePdfKit();
  const doc = new PDFDocument({ size: 'A4', margin: 44, font, lang: 'ko-KR',
    info: { Title: quote.title, Author: 'salesINFO', CreationDate: new Date(`${quote.createdAt}+09:00`) } });
  const chunks = [];
  const completed = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => {
      const result = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
      }
      resolve(result);
    });
  });
  drawQuotePdf(doc, quote);
  doc.end();
  return completed;
}

function quotePdfFilename(quoteId) {
  return `salesINFO-${quoteId}.pdf`;
}

async function quotePdfResponse(db, env, id, deliveryId) {
  const quote = await findQuote(db, id);
  await record(db, 'deal', quote.dealId);
  if (quote.status !== '승인') fail(409, '승인된 견적서만 발송용 PDF로 열 수 있습니다.');
  let bytes;
  if (deliveryId !== null) {
    if (!/^QM-[A-F0-9]{32}$/.test(deliveryId)) fail(404, '첨부 PDF를 찾을 수 없습니다.');
    const delivery = await statement(db, 'SELECT attachmentPdf FROM quote_deliveries WHERE id = ? AND quoteId = ?', [deliveryId, id]).first();
    if (!delivery?.attachmentPdf) fail(404, '첨부 PDF를 찾을 수 없습니다.');
    bytes = bytesFromBase64(delivery.attachmentPdf);
  } else {
    const current = await statement(db, `SELECT attachmentPdf FROM quote_deliveries WHERE quoteId = ? AND mode = ? AND status <> 'failed'`, [id, quoteMailMode(env)]).first();
    bytes = current?.attachmentPdf ? bytesFromBase64(current.attachmentPdf) : await renderQuotePdf(quote, env);
  }
  return new Response(bytes, { headers: { ...baseHeaders, 'Content-Type': 'application/pdf',
    'Content-Disposition': `inline; filename="${quotePdfFilename(id)}"` } });
}
