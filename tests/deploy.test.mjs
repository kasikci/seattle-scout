import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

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

const timer=()=>readFileSync('.github/workflows/refresh.yml','utf8');

test('every main build explicitly arms the timer, including bot dispatches',()=>{
  const pages=readFileSync('.github/workflows/pages.yml','utf8');
  const job=pages.split('\n  arm-refresh:')[1];
  assert.ok(job);
  assert.match(job,/needs: build/);
  assert.match(job,/github\.ref == 'refs\/heads\/main'/);
  assert.match(job,/gh workflow run refresh\.yml .*--ref main -f source_run="\$GITHUB_RUN_ID"/);
  assert.doesNotMatch(job,/uses:|github\.actor|github\.event_name|contents: write|pages: write|id-token: write/);
});

test('the isolated main timer accepts an explicit release ID',()=>{
  const file=timer();
  assert.match(file,/workflow_dispatch:\s+inputs:\s+source_run:/);
  assert.match(file,/github\.ref == 'refs\/heads\/main'/);
  assert.match(file,/name: refresh-delay\s+deployment: false/);
  assert.match(file,/actions: write/);
  assert.doesNotMatch(file,/workflow_run:|uses:|contents: write|pages: write|id-token: write/);
});

// Run the actual timer step with no credentials, network or real sleep.
function tick(startAge,timerAge,latest='123') {
  const script=timer().split('        run: |\n')[1];
  const mocks=`
    function date { if [[ $1 == +%s ]]; then echo 1000; else echo "$2"; fi; }
    function sleep { echo "wait $1"; }
    function gh {
      if [[ $1 != api ]]; then echo "$@"; return; fi
      case "$2" in
        */runs/123) echo "$STARTED" ;;
        */runs/456) echo "$ARMED" ;;
        */pages.yml/runs\?*) echo "$LATEST" ;;
        *) return 1 ;;
      esac
    }
  `;
  return spawnSync('bash',['-eu','-c',mocks+script],{encoding:'utf8',env:{
    STARTED:String(1000-startAge), ARMED:String(1000-timerAge), LATEST:latest,
    SOURCE_RUN:'123', GITHUB_RUN_ID:'456', GITHUB_REPOSITORY:'kasikci/seattle-scout',
  }});
}

test('the timer counts the build time toward five minutes and publishes once',()=>{
  const result=tick(283,243);
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),'wait 17\nworkflow run pages.yml --repo kasikci/seattle-scout --ref main');
});

test('an absent wait timer cannot cause rapid dispatches',()=>{
  const result=tick(45,5);
  assert.equal(result.status,1);
  assert.doesNotMatch(result.stdout,/workflow run|wait \d/);
});

test('a newer release or a failed streak suppresses the delayed refresh',()=>{
  for(const latest of ['124','0']) {
    const result=tick(311,245,latest);
    assert.equal(result.status,0,result.stderr);
    assert.doesNotMatch(result.stdout,/workflow run|wait \d/);
  }
});
