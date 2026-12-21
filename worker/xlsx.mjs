const xlsxXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const xlsxSheetNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const xlsxOfficeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xlsxPackageRel = 'http://schemas.openxmlformats.org/package/2006/relationships';
const xlsxTypes = 'http://schemas.openxmlformats.org/package/2006/content-types';
const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const xlsxEncoder = new TextEncoder();

function xlsxEscape(value) {
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, '\uFFFD')
    .replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
}

function xlsxColumn(index) {
  let label = '';
  for (let remaining = index + 1; remaining; remaining = Math.floor((remaining - 1) / 26)) {
    label = String.fromCharCode(65 + (remaining - 1) % 26) + label;
  }
  return label;
}

function xlsxDate(value) {
  if (!value || value < '1900-01-01') return value;
  const withTime = value.length > 10;
  const serial = Date.parse(`${value}${withTime ? 'Z' : 'T00:00:00Z'}`) / 86_400_000 + 25_569;
  if (!Number.isFinite(serial)) return value;
  return { number: serial < 61 ? serial - 1 : serial, style: withTime ? 4 : 3 };
}

function xlsxWon(value) {
  return { number: value, style: 8 };
}

function xlsxCell(ref, value, header, wrap, editable) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return `<c r="${ref}" s="${editable ? 6 : 5}"><v>${value}</v></c>`;
  if (typeof value === 'object') return `<c r="${ref}" s="${value.style}"><v>${value.number}</v></c>`;
  const text = xlsxEscape(String(value).replace(/_x[0-9a-f]{4}_/gi, literal => `_x005F_${literal.slice(1)}`));
  // Explicit string cells keep user-entered text literal, even when it begins with a formula character.
  return `<c r="${ref}"${header ? ' s="1"' : editable ? ' s="7"' : wrap ? ' s="2"' : ''} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
}

function xlsxWorksheet({ headers, widths, rows, wrap = [], heights = {}, filter = true, editable = [], hidden = [], choices = [] }) {
  const content = [headers, ...rows].map((row, index) => {
    const line = index + 1;
    const height = index === 0 ? 28 : heights[line];
    const cells = row.map((value, column) => xlsxCell(`${xlsxColumn(column)}${line}`, value, index === 0, wrap.includes(column), editable.includes(column)));
    return `<row r="${line}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells.join('')}</row>`;
  });
  const range = `A1:${xlsxColumn(headers.length - 1)}${content.length}`;
  const columns = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"${hidden.includes(index) ? ' hidden="1"' : ''}/>`).join('');
  const validation = choices.length && rows.length ? `<dataValidations count="${choices.length}">${choices.map(({ column, values }) => {
    const label = xlsxColumn(column);
    return `<dataValidation type="list" showErrorMessage="1" sqref="${label}2:${label}${content.length}"><formula1>&quot;${xlsxEscape(values.join(','))}&quot;</formula1></dataValidation>`;
  }).join('')}</dataValidations>` : '';
  return `${xlsxXml}<worksheet xmlns="${xlsxSheetNs}"><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="16"/><cols>${columns}</cols><sheetData>${content.join('')}</sheetData>${filter && rows.length ? `<autoFilter ref="${range}"/>` : ''}${validation}</worksheet>`;
}

const xlsxStyles = `${xlsxXml}<styleSheet xmlns="${xlsxSheetNs}">
  <numFmts count="3"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd hh:mm:ss"/><numFmt numFmtId="166" formatCode="#,##0&quot;원&quot;"/></numFmts>
  <fonts count="2"><font><sz val="11"/><name val="Malgun Gothic"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Malgun Gothic"/></font></fonts>
  <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF245744"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF4D8"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="3" fontId="0" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const xlsxCrcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xEDB88320 : 0);
  return crc;
});

function xlsxCrc(bytes) {
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) crc = (crc >>> 8) ^ xlsxCrcTable[(crc ^ byte) & 0xFF];
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function xlsxZip(files) {
  const chunks = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const [path, content] of files) {
    const name = xlsxEncoder.encode(path);
    const data = xlsxEncoder.encode(content);
    const crc = xlsxCrc(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034B50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x800, true);
    local.setUint16(12, 0x21, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014B50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x800, true);
    entry.setUint16(14, 0x21, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    chunks.push(local.buffer, name, data);
    directory.push(entry.buffer, name);
    offset += local.byteLength + name.length + data.length;
    directorySize += entry.byteLength + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054B50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...directory, end.buffer], { type: xlsxMime });
}

function makeXlsx(sheets) {
  const override = (file, kind) => `<Override PartName="/xl/${file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`;
  const relationship = (id, type, target) => `<Relationship Id="rId${id}" Type="${xlsxOfficeRel}/${type}" Target="${target}"/>`;
  const worksheets = sheets.map((sheet, index) => [`worksheets/sheet${index + 1}.xml`, xlsxWorksheet(sheet)]);
  const sheetsXml = sheets.map(({ name }, index) => `<sheet name="${xlsxEscape(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
  return xlsxZip([
    ['[Content_Types].xml', `${xlsxXml}<Types xmlns="${xlsxTypes}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${override('workbook.xml', 'sheet.main')}${override('styles.xml', 'styles')}${worksheets.map(([file]) => override(file, 'worksheet')).join('')}</Types>`],
    ['_rels/.rels', `${xlsxXml}<Relationships xmlns="${xlsxPackageRel}">${relationship(1, 'officeDocument', 'xl/workbook.xml')}</Relationships>`],
    ['xl/workbook.xml', `${xlsxXml}<workbook xmlns="${xlsxSheetNs}" xmlns:r="${xlsxOfficeRel}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheetsXml}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${xlsxXml}<Relationships xmlns="${xlsxPackageRel}">${worksheets.map(([file], index) => relationship(index + 1, 'worksheet', file)).join('')}${relationship(sheets.length + 1, 'styles', 'styles.xml')}</Relationships>`],
    ['xl/styles.xml', xlsxStyles],
    ...worksheets.map(([file, body]) => [`xl/${file}`, body]),
  ]);
}
