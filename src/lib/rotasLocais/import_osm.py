import json, sys, xml.etree.ElementTree as ET
source, output = sys.argv[1:]
doc=ET.parse(source).getroot()
def tags(x):
    return {t.get('k'):t.get('v') for t in x.findall('tag')}
roads={'trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','unclassified','residential','living_street','service'}
deny={'no','private','destination','delivery','customers','permit','agricultural','forestry','emergency'}
nodes={}
for n in doc.findall('node'):
    t=tags(n)
    if (t.get('barrier') and t['barrier'] not in ('cattle_grid','toll_booth','border_control','entrance','no')) or next((t[k] for k in ('motorcycle','motor_vehicle','vehicle','access') if k in t),'yes') in deny:
        continue
    nodes[n.get('id')]=[round(float(n.get('lat')),6),round(float(n.get('lon')),6)]
ways=[]; ids={}; edgepairs=[]
for w in doc.findall('way'):
    t=tags(w)
    if t.get('highway') not in roads or t.get('area')=='yes' or t.get('service') in ('driveway','parking_aisle','drive-through') or t.get('smoothness') in ('impassable','very_horrible'):
        continue
    if next((t[k] for k in ('motorcycle','motor_vehicle','vehicle','access') if k in t),'yes') in deny:
        continue
    if any(k in t for k in ('access:conditional','vehicle:conditional','motor_vehicle:conditional','motorcycle:conditional','oneway:conditional','oneway:motorcycle:conditional','motor_vehicle:forward','motor_vehicle:backward','motorcycle:forward','motorcycle:backward')):
        continue
    flag=next((t[k] for k in ('oneway:motorcycle','oneway:motor_vehicle','oneway') if k in t),'yes' if t.get('junction') in ('roundabout','circular') else 'no')
    if flag not in ('no','0','false','yes','1','true','-1','reverse'):continue
    wi=len(ways);ways.append(w.get('id'))
    ns=[r.get('ref') for r in w.findall('nd')]
    for a,b in zip(ns,ns[1:]):
        if a==b or a not in nodes or b not in nodes or nodes[a]==nodes[b]:continue
        for n in (a,b):
            if n not in ids:ids[n]=len(ids)
        edgepairs.append([ids[a],ids[b],wi,-1 if flag in ('-1','reverse') else 1 if flag in ('yes','true','1') else 0])
way_ids={w:i for i,w in enumerate(ways)}
rules=[];unsupported=set()
for r in doc.findall('relation'):
    t=tags(r)
    if not t.get('type','').startswith('restriction'):continue
    if set(t.get('except','').split(';')) & {'motorcycle','motor_vehicle','vehicle'}:continue
    mode=t.get('restriction:motorcycle') or t.get('restriction:motor_vehicle') or t.get('restriction')
    m={x.get('role'):(x.get('type'),x.get('ref')) for x in r.findall('member')}
    frm=way_ids.get(m.get('from',(None,None))[1]);to=way_ids.get(m.get('to',(None,None))[1]);via=m.get('via',(None,None))
    if frm is None:continue
    if not mode or via[0]!='node' or via[1] not in ids or ':conditional' in ''.join(t):
        unsupported.add(frm);continue
    if mode.startswith('only_') and to is None:
        unsupported.add(frm);continue
    if to is not None:rules.append([ids[via[1]],frm,to,int(mode.startswith('only_'))])
with open(output,'w') as f:
    json.dump({'source':'OpenStreetMap contributors, ODbL 1.0','bbox':[-44.489,-4.239,-44.423,-4.176], 'nodes':[nodes[v] for v in ids], 'edges':[e for e in edgepairs if e[2] not in unsupported], 'rules':rules},f,separators=(',',':'))
