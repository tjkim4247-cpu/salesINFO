import { mkdir, rm, writeFile } from 'node:fs/promises';

const output = new URL('../pages-dist/', import.meta.url);
const demoUrl = 'https://salesinfo-screen-preview.tjkim4247.workers.dev/';
const page = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>salesINFO 체험 시안</title>
</head>
<body>
  <main>
    <h1>salesINFO 체험 시안</h1>
    <p>공개 체험 시안에서 로그인 없이 샘플 데이터를 조회하고 수정할 수 있습니다.</p>
    <p><a href="${demoUrl}">공개 체험 시안 열기</a></p>
  </main>
</body>
</html>
`;

await mkdir(output, { recursive: true });
// Clear the previous generated function when this build runs in an existing checkout.
await rm(new URL('_worker.js', output), { force: true });
await Promise.all([
  writeFile(new URL('index.html', output), page),
  writeFile(new URL('404.html', output), page),
]);
