'use strict';

function fileSizeLabel(size) {
  return size < 1024 ? `${size} B` : size < 1024*1024 ? `${Math.ceil(size/1024)} KB` : `${(size/1024/1024).toFixed(1)} MB`;
}

function attachmentRows(files,editable) {
  return files.map(file=>{
    const preview = ['image/png','image/jpeg','application/pdf','text/plain'].includes(file.mime);
    const id = escapeHtml(file.id);
    return `<div class="file-entry"><span>${escapeHtml(file.name)} · ${fileSizeLabel(file.size)}</span>
      ${preview ? `<button type="button" class="button text" data-file-preview="${id}">미리보기</button>` : ''}
      <a class="button text" href="/api/attachments/${id}/download" download="${escapeHtml(file.name)}">받기</a>
      ${editable ? `<button type="button" class="button text" data-file-remove="${id}">삭제</button>` : ''}</div>`;
  }).join('') || '<p class="muted">등록된 파일이 없습니다.</p>';
}

function attachmentPanel(kind,recordId,label,editable) {
  const files = (data.attachments || []).filter(f=>f.kind===kind && f.recordId===recordId);
  return `<details class="record-files" data-file-kind="${escapeHtml(kind)}" data-file-record="${escapeHtml(recordId)}" data-editable="${Boolean(editable)}">
    <summary>${escapeHtml(label)} · <span data-file-count>${files.length}</span>개</summary>
    <div data-file-list>${attachmentRows(files,editable)}</div>
    ${editable ? `<label>파일 추가 <input type="file" data-file-add multiple accept=".pdf,.png,.jpg,.jpeg,.txt,.docx,.xlsx,.eml"></label>
    <small>파일당 최대 5 MB · PDF, JPG, PNG, TXT는 미리보기 지원 · DOCX, XLSX, EML은 다운로드 지원</small>` : ''}
    <p role="status" data-file-status></p><div class="file-preview" data-file-view></div></details>`;
}

function refreshAttachmentRows(panel) {
  const files = data.attachments.filter(f=>f.kind===panel.dataset.fileKind && f.recordId===panel.dataset.fileRecord);
  panel.querySelector('[data-file-count]').textContent=files.length;
  panel.querySelector('[data-file-list]').innerHTML=attachmentRows(files,panel.dataset.editable==='true');
}

function fileBase64(file) {
  return new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(new Error('파일을 읽을 수 없습니다.'));
    reader.readAsDataURL(file);
  });
}

async function addRecordFiles(event) {
  const input = event.target;
  if (!input.matches('[data-file-add]')) return;
  const panel = input.closest('.record-files');
  const status = panel.querySelector('[data-file-status]');
  const selected = Array.from(input.files);
  const failures = [];
  let saved = 0;
  input.disabled = true;
  for (const file of selected) {
    try {
      if (!file.size || file.size>5*1024*1024) throw new Error('1바이트부터 5 MB까지 추가할 수 있습니다.');
      status.textContent=`${file.name} 저장 중…`;
      const result=await api('/api/attachments',{action:'add',kind:panel.dataset.fileKind,recordId:panel.dataset.fileRecord,name:file.name,encoded:await fileBase64(file)});
      if (!data.attachments.some(f=>f.id===result.id)) data.attachments.push(result);
      refreshAttachmentRows(panel);
      saved++;
    } catch(error) { failures.push(`${file.name} · ${error.message}`); }
  }
  status.textContent=[`파일 ${saved}개 저장`,...failures].join(' / ');
  input.value='';
  input.disabled=false;
}

async function attachmentClick(event) {
  const button=event.target.closest('[data-file-preview],[data-file-close],[data-file-remove]');
  if (!button) return;
  const panel=button.closest('.record-files');
  const view=panel.querySelector('[data-file-view]');
  const status=panel.querySelector('[data-file-status]');
  if (button.hasAttribute('data-file-close')) {
    const trigger=Array.from(panel.querySelectorAll('[data-file-preview]')).find(b=>b.dataset.filePreview===view.dataset.id);
    view.replaceChildren(); trigger?.focus(); return;
  }
  const file=data.attachments.find(f=>f.id===(button.dataset.filePreview || button.dataset.fileRemove));
  if (!file) return;
  try {
    if (button.hasAttribute('data-file-remove')) {
      if (!window.confirm(`${file.name} 파일을 삭제할까요?`)) return;
      button.disabled=true;
      await api('/api/attachments',{action:'remove',id:file.id});
      data.attachments=data.attachments.filter(f=>f.id!==file.id);
      if (view.dataset.id===file.id) view.replaceChildren();
      refreshAttachmentRows(panel);
      status.textContent='파일을 삭제했습니다.';
      return;
    }
    view.dataset.id=file.id;
    const close=document.createElement('button');
    close.type='button'; close.className='button'; close.dataset.fileClose=''; close.textContent='미리보기 닫기';
    const heading=document.createElement('strong'); heading.textContent=file.name;
    const src=`/api/attachments/${encodeURIComponent(file.id)}/preview`;
    const el=document.createElement(file.mime.startsWith('image/') ? 'img' : file.mime==='text/plain' ? 'pre' : 'iframe');
    const toolbar=document.createElement('div');
    toolbar.className='file-entry';
    toolbar.append(heading,close);
    if (file.mime==='application/pdf') {
      const link=document.createElement('a');
      link.href=src; link.target='_blank'; link.rel='noopener'; link.textContent='새 창에서 PDF 열기';
      toolbar.append(link);
    }
    view.replaceChildren(toolbar,el);
    close.focus();
    if (file.mime==='text/plain') {
      const response=await fetch(src,{cache:'no-store'});
      if (!response.ok) throw new Error('파일을 불러올 수 없습니다.');
      el.textContent=await response.text();
    } else {
      if (el.tagName==='IMG') el.alt=file.name; else el.title=file.name;
      el.src=src;
    }
  } catch(error) { status.textContent=error.message; button.disabled=false; }
}

document.addEventListener('change',addRecordFiles);
document.addEventListener('click',attachmentClick);
