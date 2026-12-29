// @vitest-environment node

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const IMPLEMENTATION_ROOT = 'src/app/api-routes';
const ENTRY_ROOT = 'app/api';

const routeFiles = readdirSync(IMPLEMENTATION_ROOT, {
  recursive: true,
  encoding: 'utf8',
})
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => /(^|\/)route\.ts$/.test(file))
  .sort();

const getExportedMethods = (source: string) => {
  const exportNames = source.match(
    /export\s+(?:async\s+function\s+\w+|const\s+\{[^}]*\}|\{[^}]*\})/g,
  );

  return [
    ...new Set(
      exportNames?.join(' ').match(/\b(?:GET|POST|PUT|PATCH|DELETE)\b/g),
    ),
  ].sort();
};

// app/api에 엔트리가 없으면 구현이 있어도 Next.js가 라우트를 만들지 않아 404가 난다.
describe('API 라우트 엔트리', () => {
  it.each(routeFiles)('app/api가 %s 구현을 모두 노출한다', (file) => {
    const entryPath = join(ENTRY_ROOT, file);
    const methods = getExportedMethods(
      readFileSync(join(IMPLEMENTATION_ROOT, file), 'utf8'),
    );

    expect(methods).not.toEqual([]);
    expect(existsSync(entryPath), `${ENTRY_ROOT}/${file} 파일이 없습니다`).toBe(
      true,
    );

    const entrySource = readFileSync(entryPath, 'utf8');
    expect(entrySource).toContain(
      `@app/api-routes/${file.replace(/\.ts$/, '')}'`,
    );
    expect(getExportedMethods(entrySource)).toEqual(methods);
  });
});
