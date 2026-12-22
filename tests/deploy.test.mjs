import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const name of ['pages','benchmark']) {
  test(name+' workflow uses pinned actions and read-only checkout',()=>{
    const file=readFileSync('.github/workflows/'+name+'.yml','utf8');
    const actions=[...file.matchAll(/uses:\s*(\S+)/g)];
    assert.ok(actions.length);
    for(const [,ref] of actions) assert.match(ref,/^actions\/[\w-]+@[0-9a-f]{40}$/);
    assert.match(file,/persist-credentials: false/);
    assert.doesNotMatch(file,/contents: write|pull_request_target/);
    if(name==='pages') {
      const [build,deploy]=file.split('\n  deploy:');
      assert.doesNotMatch(build,/pages: write|id-token: write/);
      assert.match(deploy,/github\.ref == 'refs\/heads\/main'/);
    }
  });
}
