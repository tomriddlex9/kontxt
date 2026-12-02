"""Govern, publish and execute all three noneligibility output types locally.

Uses synthetic fixtures and real HTTP/Temporal/CEL paths. It does not forge test
evidence, approvals, data grants or signed artifacts. Reports contain counts only.
"""
import json
import os
import time
from datetime import date, timedelta
from pathlib import Path

import httpx

root = Path(__file__).resolve().parents[2]
if (root / '.env').exists():
    for line in (root / '.env').read_text().splitlines():
        if line and not line.startswith('#') and '=' in line:
            key,value = line.split('=',1)
            os.environ.setdefault(key,value)
seed = json.loads((root/'db/seed/demo.json').read_text())
priya = next(person for person in seed['employees'] if person['id']=='E1042')
outputs = {
    'value': ('min(leave.pl_balance, 60)',min(priya['plBalance'],60)),
    'classification': ('employee.employment_type',priya['employmentType']),
    'checklist': ("['Request leave approval']",['Request leave approval']),
}
studio,runtime = os.environ['STUDIO_API_URL'],os.environ['ORCHESTRATOR_URL']
summary = {}
with httpx.Client(timeout=30) as client:
    sessions = {}
    def call(method,path,role='owner',body=None):
        response = client.request(method,studio+path,headers=sessions[role],json=body)
        response.raise_for_status()
        return response.json()
    try:
        for role in ['owner','reviewer','data']:
            response = client.post(studio+'/v1/auth/login',json={
                'email':role+'@context.local','password':os.environ['SEED_ADMIN_PASSWORD']})
            response.raise_for_status()
            sessions[role]={'authorization':'Bearer '+response.json()['session_token']}
        for kind,(expression,expected_value) in outputs.items():
            detail = call('POST','/v1/contexts',body={'source':'template','templateId':'ctx_pl_elig',
                'domain':'HR','name':'[Verification] '+kind+' leave result',
                'question':'What does the leave policy return for this request?'})
            context_id,version = detail['id'],detail['version']
            base=f'/v1/contexts/{context_id}/versions/{version}'
            def patch(step,changes):
                global detail
                detail=call('PATCH',base+'/'+step,body={'revision':detail['assembly']['revision'],'patch':changes})
            patch('describe',{'outcomeType':kind,'outcomes':['Answered','Not applicable',"Can't decide"],
                'sampleQuestions':['What does this request return?','What policy rules apply?','Which missing facts prevent an answer?'],
                'describeAccepted':True})
            patch('knowledge',{'confirmedRules':[f"{pin['kpId']}:{rule}" for pin in detail['pins'] for rule in pin['ruleIds']]})
            mappings=detail['assembly']['mappings']
            for mapping in mappings.values():
                if mapping['target']['kind']=='none':
                    mapping['target']={'kind':'question'}
                mapping['status']='confirmed'
            patch('data',{'mappings':mappings})
            logic={'chainAccepted':True,'outputExpression':expression}
            if kind=='value':
                logic['outputUnit']='days'
            patch('logic',logic)
            examples=[]
            for label,employee,days,start,status in [
                ('answered','E1042',5,'2026-12-14','answered'),
                ('balance boundary','E1042',priya['plBalance']+1,'2026-12-14','not_applicable'),
                ('notice boundary','E1042',5,'2026-12-04','not_applicable'),
                ('contract boundary','E1219',1,'2026-12-14','not_applicable'),
                ('missing balance','TEST_MISSING_BALANCE',5,'2026-12-14','cant_decide'),
            ]:
                for repetition in range(2):
                    examples.append({'id':f'{kind}_{len(examples)}','label':f'{label} {repetition+1}',
                        'input':{'employeeId':employee,'days':days,'start_date':start,'today':'2026-12-02'},
                        'expected':expected_value if status=='answered' else None,'expectedStatus':status,
                        **({'expectedUnit':'days'} if kind=='value' else {})})
            patch('test',{'examples':examples})
            patch('publish',{'callers':['asker','context_owner','admin']})
            tests=call('POST',base+'/tests:run')
            if 'id' in tests:
                for _ in range(300):
                    job=call('GET','/v1/agent-runs/'+tests['id'])
                    if job['status'] in {'done','failed'}:
                        break
                    time.sleep(.2)
                assert job['status']=='done','Actual output examples did not complete'
                detail=call('GET','/v1/contexts/'+context_id)
                tests=detail['assembly']['tests']
            assert tests['pass']==tests['total']==10 and tests['coverage']['complete'], 'Strict output coverage failed'
            detail=call('POST',base+':submit')
            approvals=detail['assembly']['approvals']
            roles={'context_owner':'owner','policy_owner':'reviewer','data_owner':'data'}
            for approval in approvals:
                call('POST','/v1/approvals/'+approval['id']+':decide',role=roles[approval['role']],body={'result':'approved'})
            call('POST',base+':publish')
            for _ in range(100):
                detail=call('GET','/v1/contexts/'+context_id)
                if detail['state'] in {'live','needs_attention','expiring'}:
                    break
                time.sleep(.2)
            assert detail['liveVersion']==version,'Reviewed output version was not activated'
            identity=call('GET','/v1/auth/me')
            response=client.post(runtime+f'/v1/contexts/{context_id}:run',
                headers={'authorization':'Bearer '+identity['access_token']},json={'employee_id':'E1042',
                'inputs':{'days':5,'start_date':(date.today()+timedelta(days=30)).isoformat()}})
            response.raise_for_status()
            package=response.json()
            assert package['outcome']['type']==kind and package['outcome']['status']=='answered'
            assert package['outcome']['value']==expected_value
            assert package['outcome'].get('unit')==('days' if kind=='value' else None)
            for _ in range(100):
                saved=client.get(studio+'/v1/runs/'+package['run_id'],headers=sessions['owner'])
                if saved.status_code==200:
                    break
                time.sleep(.1)
            assert saved.status_code==200 and saved.json()==package,'Saved typed package differs from its executed result'
            summary[kind]={'contextId':context_id,'examples':tests['total'],'approvals':len(approvals),'saved':True}
        (root/'.local/output-check.json').write_text(json.dumps(summary,indent=2)+'\n')
        print('Typed output integration passed: value/classification/checklist, 30 strict examples, scoped approvals, publication, real CEL and exact saved packages.')
    finally:
        for headers in sessions.values():
            client.post(studio+'/v1/auth/logout',headers=headers)
