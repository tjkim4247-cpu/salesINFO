const columns = [
  ['code', '품목 코드', 40], ['name', '품목명', 80], ['category', '분류', 60],
  ['unit', '판매 단위', 20], ['unitPrice', '기본 판매 단가 (원)', 20], ['description', '품목 설명', 500],
];
const isBlank = value => value == null || (typeof value === 'string' && !value.trim());

export const catalogChangeSheet = '품목 변경';
export const catalogChangeHeaders = ['품목 코드', '품목명', '분류', '판매 단위', '기본 판매 단가 (원)', '사용 상태', '품목 설명',
  '품목 식별자', '기준 버전', '기준 단가 (원)', '기준 상태'];
export const catalogStatusLabels = ['사용 중지', '사용 중'];

async function readCatalogSheet(file, readExcelFile, name) {
  let sheets;
  try {
    sheets = await readExcelFile(file, { worker: false, trim: false });
  } catch {
    throw new Error('엑셀 파일을 읽지 못했습니다. 파일을 .xlsx 형식으로 다시 저장해 주세요.');
  }
  const cells = sheets.find(sheet => sheet.sheet === name)?.data;
  if (!cells) throw new Error(`다운로드한 파일의 ‘${name}’ 시트를 확인해 주세요.`);
  return cells;
}

function catalogCell(value, limit, price = false) {
  if (isBlank(value)) return '';
  if (typeof value !== 'string') return typeof value === 'number' ? value : false;
  const text = value.trim();
  if (price) {
    const digits = (/^\d{1,3}(,\d{3})+$/.test(text) ? text.replaceAll(',', '') : text).replace(/^0+(?=\d)/, '');
    return digits.length <= limit ? digits : false;
  }
  return text.length <= limit ? text : `${text.slice(0, limit)}…`;
}

export async function readCatalogImportWorkbook(file, readExcelFile) {
  const cells = await readCatalogSheet(file, readExcelFile, '품목 등록');
  const header = cells[4] || [];
  if (!columns.every(([, label], index) => header[index + 1] === label)) {
    throw new Error('양식의 5행 제목과 열 순서를 확인해 주세요.');
  }
  const rows = [];
  for (const [offset, row] of cells.slice(5).entries()) {
    if (row.every(isBlank)) continue;
    const line = offset + 6;
    if (!isBlank(row[0]) || row.slice(columns.length + 1).some(value => !isBlank(value))) {
      throw new Error(`${line}행에 양식의 입력 열을 벗어난 값이 있습니다. B열부터 G열에 입력해 주세요.`);
    }
    const values = Object.fromEntries(columns.map(([key, , limit], index) => [key, catalogCell(row[index + 1], limit, key === 'unitPrice')]));
    rows.push({ line, ...values });
    if (rows.length > 100) throw new Error('한 번에 최대 100개 품목을 등록할 수 있습니다.');
  }
  if (!rows.length) throw new Error('6행부터 등록할 품목을 입력해 주세요.');
  return rows;
}

export async function readCatalogChangeWorkbook(file, readExcelFile) {
  const cells = await readCatalogSheet(file, readExcelFile, catalogChangeSheet);
  const header = cells[0] || [];
  if (!catalogChangeHeaders.every((label, index) => header[index] === label)) {
    throw new Error('내려받은 품목 목록의 1행 제목과 열 순서를 확인해 주세요.');
  }
  const rows = [];
  for (const [offset, row] of cells.slice(1).entries()) {
    if (row.every(isBlank)) continue;
    rows.push({ line: offset + 2, code: catalogCell(row[0], 40), unitPrice: catalogCell(row[4], 20, true),
      status: catalogCell(row[5], 12), id: catalogCell(row[7], 35), version: catalogCell(row[8], 16, true),
      basePrice: catalogCell(row[9], 20, true), baseStatus: catalogCell(row[10], 12),
    });
  }
  if (!rows.length) throw new Error('변경할 품목이 있는 엑셀 파일을 선택해 주세요.');
  return rows;
}
