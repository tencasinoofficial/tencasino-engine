// 엔진이 실제로 읽은 파일의 git id 를 git 과 같은 방식으로 계산한다.
// blob id = SHA-1("blob <크기>\0" + 바이트), tree id = SHA-1("tree <크기>\0" + 항목들) — 항목 "<mode> <이름>\0" + 20바이트 id, 이름순(폴더는 "이름/").
// 웹 페이지만 여는 AI 도 GitHub https://api.github.com/repos/<저장소>/git/trees/<커밋> 의 src·package.json id 와 문자열 두 개만 비교하면 된다.
// src/ 의 모든 파일은 일반 파일(100644), 폴더는 40000.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const sha1 = (head, body) => createHash('sha1').update(Buffer.concat([Buffer.from(head), body])).digest('hex');
export const blobId = bytes => sha1(`blob ${bytes.length}\0`, bytes);
export function treeId(dir, skip = []) {
  const ents = readdirSync(dir, { withFileTypes: true }).filter(f => !skip.includes(f.name)).map(f => {
    const p = join(dir, f.name);
    return f.isDirectory() ? { name: f.name, key: f.name + '/', mode: '40000', id: treeId(p) } : { name: f.name, key: f.name, mode: '100644', id: blobId(readFileSync(p)) };
  });
  ents.sort((a, b) => Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)));
  const body = Buffer.concat(ents.map(e => Buffer.concat([Buffer.from(`${e.mode} ${e.name}\0`), Buffer.from(e.id, 'hex')])));
  return sha1(`tree ${body.length}\0`, body);
}
