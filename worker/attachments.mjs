const attachmentTypes = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  txt: 'text/plain', eml: 'message/rfc822', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};
const attachmentMaxSize = 5 * 1024 * 1024;
const attachmentOwners = {
  visit: 'SELECT owner FROM field_visits WHERE id=?',
  quote: 'SELECT d.owner FROM quotes q JOIN deals d ON d.id=q.dealId WHERE q.id=?',
  sample: 'SELECT v.owner FROM field_samples s JOIN field_visits v ON v.id=s.visitId WHERE s.id=?',
  design: 'SELECT v.owner,e.assignee FROM pack_design_events e JOIN field_visits v ON v.id=e.visitId WHERE e.id=?',
  order: 'SELECT v.owner FROM field_orders o JOIN field_visits v ON v.id=o.visitId WHERE o.id=?',
  reorder: 'SELECT v.owner FROM pack_reorders o JOIN field_visits v ON v.id=o.visitId WHERE o.id=?',
  contract: 'SELECT owner FROM contracts WHERE id=?', ticket: 'SELECT owner FROM tickets WHERE id=?',
  lead: 'SELECT owner FROM leads WHERE id=?', deal: 'SELECT owner FROM deals WHERE id=?',
  account: 'SELECT owner FROM accounts WHERE id=?'
};

async function attachmentEditor(db,user,kind,recordId) {
  if (!Object.hasOwn(attachmentOwners,kind)) fail(422,'첨부 대상 종류를 확인해 주세요.');
  const target = await statement(db,attachmentOwners[kind],[recordId]).first();
  if (!target) fail(404,'첨부 대상 기록이 없습니다.');
  if (target.assignee !== user.id) checkEditor(user,target);
}

function attachmentBytes(encoded) {
  if (typeof encoded !== 'string' || !encoded.length || encoded.length > Math.ceil(attachmentMaxSize/3)*4 || encoded.length%4) fail(422,'빈 파일이거나 파일 크기를 초과했습니다.');
  let bytes;
  try { bytes = atob(encoded); } catch { fail(422,'파일을 읽을 수 없습니다.'); }
  if (bytes.length > attachmentMaxSize || !bytes.length) fail(422,'파일당 최대 5 MB까지 추가할 수 있습니다.');
  return bytes;
}

async function attachmentApi(request,url,db,user) {
  if (request.method === 'GET') {
    const match = /^\/api\/attachments\/(F-[0-9A-F]{32})\/(preview|download)$/.exec(url.pathname);
    if (!match) fail(404,'첨부 파일 주소를 확인해 주세요.');
    const file = await statement(db,'SELECT * FROM record_attachments WHERE id=?',[match[1]]).first();
    if (!file) fail(404,'첨부 파일을 찾을 수 없습니다.');
    const preview = match[2] === 'preview';
    if (preview && !['image/png','image/jpeg','application/pdf','text/plain'].includes(file.mime)) fail(415,'이 형식은 내려받아 열어 주세요.');
    const chunks = await statement(db,'SELECT encoded FROM attachment_chunks WHERE attachmentId=? ORDER BY seq',[file.id]).run();
    const bytes = Uint8Array.from(atob(chunks.results.map(row=>row.encoded).join('')), ch=>ch.charCodeAt(0));
    const name = encodeURIComponent(file.name).replace(/'/g,'%27');
    return new Response(bytes,{headers:{
      'Content-Type': file.mime === 'text/plain' ? 'text/plain; charset=utf-8' : file.mime,
      'Content-Disposition': (preview?'inline':'attachment')+"; filename*=UTF-8''"+name,
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'self'"
    }});
  }
  if (request.method !== 'POST' || url.pathname !== '/api/attachments') fail(405,'첨부 요청을 확인해 주세요.');
  const body = await readRequest(request,url.origin,true,Math.ceil(attachmentMaxSize/3)*4+4096);
  if (body.action === 'remove') {
    const file = await statement(db,'SELECT * FROM record_attachments WHERE id=?',[field(body,'id','파일',35,true)]).first();
    if (!file) fail(404,'첨부 파일을 찾을 수 없습니다.');
    await attachmentEditor(db,user,file.kind,file.recordId);
    await db.batch([statement(db,'DELETE FROM attachment_chunks WHERE attachmentId=?',[file.id]),statement(db,'DELETE FROM record_attachments WHERE id=?',[file.id])]);
    return json({id:file.id});
  }
  if (body.action !== 'add') fail(422,'첨부 작업을 확인해 주세요.');
  const recordId = field(body,'recordId','업무 기록',80,true);
  const kind = field(body,'kind','종류',16,true);
  await attachmentEditor(db,user,kind,recordId);
  const {file,writes} = attachmentWrites(db,user,kind,recordId,body);
  await db.batch(writes);
  return json(file,201);
}

function attachmentWrites(db,user,kind,recordId,body) {
  const name = field(body,'name','파일 이름',150,true);
  const extension = name.includes('.') && name.split('.').at(-1).toLowerCase();
  if (!Object.hasOwn(attachmentTypes,extension) || /[\\/\u0000-\u001f\u007f]/.test(name)) fail(422,'지원하는 파일 형식과 이름을 확인해 주세요.');
  const mime = attachmentTypes[extension];
  const bytes = attachmentBytes(body.encoded);
  const signature = {pdf:'%PDF-',png:'\x89PNG\r\n\x1a\n',jpg:'\xff\xd8\xff',jpeg:'\xff\xd8\xff',xlsx:'PK\x03\x04',docx:'PK\x03\x04'}[extension];
  if (signature && !bytes.startsWith(signature)) fail(422,'파일 내용과 확장자가 일치하지 않습니다.');
  const file = {id:idFor('F'),kind,recordId,name,mime,size:bytes.length,owner:user.id,createdAt:time()};
  const writes = [insert(db,'record_attachments',file)];
  const chunkSize = 256 * 1024;
  for (let offset=0;offset<body.encoded.length;offset+=chunkSize) {
    writes.push(insert(db,'attachment_chunks',{attachmentId:file.id,seq:offset/chunkSize,encoded:body.encoded.slice(offset,offset+chunkSize)}));
  }
  return {file,writes};
}
