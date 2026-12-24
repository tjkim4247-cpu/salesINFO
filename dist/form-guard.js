'use strict';

const savedFields = new WeakMap();
const discardDialog = document.querySelector('#discard-dialog');

function formValues(form) {
  return JSON.stringify([...form.elements]
    .filter(field => field.name && !['submit', 'reset', 'button', 'image'].includes(field.type))
    .map(field => {
      const value = field.type === 'file' ? [...field.files].map(file => [file.name, file.size, file.lastModified])
        : field.type === 'select-multiple' ? [...field.selectedOptions].map(option => option.value)
          : ['checkbox', 'radio'].includes(field.type) ? [field.value, field.checked] : field.value;
      return [field.name, value];
    }));
}

function rememberForm(form) {
  savedFields.set(form, formValues(form));
}

function rememberForms(container) {
  container.querySelectorAll('form').forEach(rememberForm);
}

function changedForms(container) {
  return [...container.querySelectorAll('form')].filter(form =>
    form.isConnected && !form.closest('dialog:not([open])') && savedFields.has(form) && savedFields.get(form) !== formValues(form));
}

function afterDraftCheck(container, proceed) {
  if (container.querySelector('form [data-pending]')) {
    notify('저장이 끝난 뒤 다시 시도해 주세요.');
    return;
  }
  const changed = changedForms(container);
  if (!changed.length) {
    proceed();
    return;
  }
  if (discardDialog.open) return;
  discardDialog.querySelector('[data-discard]').onclick = () => {
    for (const form of changed) {
      if (form.hasAttribute('data-meeting-minutes')) minutesDrafts.delete(form.dataset.week);
      rememberForm(form);
    }
    discardDialog.close();
    proceed();
  };
  discardDialog.showModal();
  discardDialog.querySelector('[data-keep-editing]').focus();
}

discardDialog.querySelector('[data-keep-editing]').addEventListener('click', () => discardDialog.close());
discardDialog.addEventListener('close', () => {
  // A queued close event can arrive after another navigation has reopened the dialog.
  if (!discardDialog.open) discardDialog.querySelector('[data-discard]').onclick = null;
});

document.addEventListener('focusin', event => {
  const form = event.target.form || event.target.closest('form');
  if (form && !savedFields.has(form)) rememberForm(form);
});

window.addEventListener('beforeunload', event => {
  if (changedForms(document).length || document.querySelector('form [data-pending]')) {
    event.preventDefault();
    event.returnValue = '';
  }
});
