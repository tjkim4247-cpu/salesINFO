import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { catalogChangeHeaders, catalogChangeSheet, catalogStatusLabels } from '../dist/catalog-import-xlsx.js';

const project = new URL('../', import.meta.url);
const files = [
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/style.css', 'style.css', 'text/css; charset=utf-8'],
  ['/data.js', 'data.js', 'text/javascript; charset=utf-8'],
  ['/quote-work.js', 'quote-work.js', 'text/javascript; charset=utf-8'],
  ['/operations.js', 'operations.js', 'text/javascript; charset=utf-8'],
  ['/lifecycle.js', 'lifecycle.js', 'text/javascript; charset=utf-8'],
  ['/reports.js', 'reports.js', 'text/javascript; charset=utf-8'],
  ['/admin.js', 'admin.js', 'text/javascript; charset=utf-8'],
  ['/meetings.js', 'meetings.js', 'text/javascript; charset=utf-8'],
  ['/staff.js', 'staff.js', 'text/javascript; charset=utf-8'],
  ['/email-auth.js', 'email-auth.js', 'text/javascript; charset=utf-8'],
  ['/enrollment.js', 'enrollment.js', 'text/javascript; charset=utf-8'],
  ['/workday.js', 'workday.js', 'text/javascript; charset=utf-8'],
  ['/workspace-tabs.js', 'workspace-tabs.js', 'text/javascript; charset=utf-8'],
  ['/sales-progress.js', 'sales-progress.js', 'text/javascript; charset=utf-8'],
  ['/business-flows.js', 'business-flows.js', 'text/javascript; charset=utf-8'],
  ['/account-address.js', 'account-address.js', 'text/javascript; charset=utf-8'],
  ['/eco-samples.js', 'eco-samples.js', 'text/javascript; charset=utf-8'],
  ['/pack-lifecycle.js', 'pack-lifecycle.js', 'text/javascript; charset=utf-8'],
  ['/attachments.js', 'attachments.js', 'text/javascript; charset=utf-8'],
  ['/quick-rules.js', 'quick-rules.js', 'text/javascript; charset=utf-8'],
  ['/quick-entry.js', 'quick-entry.js', 'text/javascript; charset=utf-8'],
  ['/sample-intake.js', 'sample-intake.js', 'text/javascript; charset=utf-8'],
  ['/field-sales.js', 'field-sales.js', 'text/javascript; charset=utf-8'],
  ['/form-guard.js', 'form-guard.js', 'text/javascript; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
];

const assets = await Promise.all(files.map(async ([path, filename, type]) => [
  path, { type, body: await readFile(new URL(`dist/${filename}`, project), 'utf8') },
]));
const catalogReader = await readFile(new URL('node_modules/read-excel-file/bundle/read-excel-file.min.js', project), 'utf8');
const catalogImport = await readFile(new URL('dist/catalog-import-xlsx.js', project), 'utf8');
assets.push(['/catalog-import-xlsx.js', { type: 'text/javascript; charset=utf-8', body: `export const readExcelFile = (() => {
  const module = { exports: {} };
  const exports = module.exports;
${catalogReader}
  return module.exports;
})();
${catalogImport}` }]);
const catalogTemplate = await readFile(new URL('worker/assets/catalog-import-template.xlsx', project));
const worker = await readFile(new URL('worker/index.mjs', project), 'utf8');
const quoteCycle = await readFile(new URL('worker/quote-cycle.mjs', project), 'utf8');
const operations = await readFile(new URL('worker/operations.mjs', project), 'utf8');
const quoteDelivery = await readFile(new URL('worker/quote-delivery.mjs', project), 'utf8');
const quotePdf = await readFile(new URL('worker/quote-pdf.mjs', project), 'utf8');
const pdfkit = await readFile(new URL('node_modules/pdfkit/js/pdfkit.standalone.js', project), 'utf8');
const quotePdfFont = await readFile(new URL('worker/assets/NotoSansKR-Regular.ttf.gz', project));
const quotePdfLibrary = `let quotePdfKit;
function loadQuotePdfKit() {
  if (quotePdfKit) return quotePdfKit;
  const module = { exports: {} };
  const exports = module.exports;
${pdfkit}
  quotePdfKit = module.exports;
  return quotePdfKit;
}
const quotePdfFontSource = '${quotePdfFont.toString('base64')}';`;
const quickRules = await readFile(new URL('dist/quick-rules.js', project), 'utf8');
const quickEntry = await readFile(new URL('worker/quick-entry.mjs', project), 'utf8');
const ecoSamples = await readFile(new URL('worker/eco-samples.mjs',project),'utf8');
const attachments = await readFile(new URL('worker/attachments.mjs', project), 'utf8');
const fieldSales = await readFile(new URL('worker/field-sales.mjs', project), 'utf8');
const packLifecycle = await readFile(new URL('worker/pack-lifecycle.mjs', project), 'utf8');
const lifecycle = await readFile(new URL('worker/lifecycle.mjs', project), 'utf8');
const admin = await readFile(new URL('worker/admin.mjs', project), 'utf8');
const meetings = await readFile(new URL('worker/meetings.mjs', project), 'utf8');
const xlsx = await readFile(new URL('worker/xlsx.mjs', project), 'utf8');
assets.push(['/xlsx.js', { type: 'text/javascript; charset=utf-8', body: xlsx }]);
const meetingExport = await readFile(new URL('worker/meeting-export.mjs', project), 'utf8');
const staff = await readFile(new URL('worker/staff.mjs', project), 'utf8');
const emailAuth = await readFile(new URL('worker/email-auth.mjs', project), 'utf8');
const enrollment = await readFile(new URL('worker/enrollment.mjs', project), 'utf8');
const output = new URL('dist/server/', project);
await mkdir(output, { recursive: true });
const catalogExportSchema = `const catalogChangeHeaders = ${JSON.stringify(catalogChangeHeaders)};
const catalogChangeSheet = ${JSON.stringify(catalogChangeSheet)};
const catalogStatusLabels = ${JSON.stringify(catalogStatusLabels)};`;
await writeFile(new URL('index.js', output), `${worker}\n${quickRules}\n${quickEntry}\n${attachments}\n${fieldSales}\n${ecoSamples}\n${packLifecycle}\n${operations}\n${quoteCycle}\n${quoteDelivery}\n${quotePdf}\n${quotePdfLibrary}\n${lifecycle}\n${admin}\n${meetings}\n${xlsx}\n${meetingExport}\n${staff}\n${emailAuth}\n${enrollment}\n${catalogExportSchema}\nconst catalogTemplateSource = '${catalogTemplate.toString('base64')}';\nconst staticAssets = new Map(${JSON.stringify(assets)});\n`);
